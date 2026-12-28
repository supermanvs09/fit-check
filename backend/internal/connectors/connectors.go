// Package connectors reads platforms. A reader only ever looks: it has no
// function that changes anything, and a secret value it happens to see is
// turned into a fingerprint at once and then forgotten.
package connectors

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/ingest"
)

// Target is what to read and where its sign-in is kept.
type Target struct {
	Platform, Endpoint, Scope, Ref string
	Workspace                      string // slug; only its own secrets can be used
	SecretDir                      string
	Private                        bool // addresses in private networks are allowed
	Settings                       map[string]any
	Writer                         bool // the access of the one-click fix, which is a different one than that of the reader
}

// Step is one line of a connection check.
type Step struct {
	Title  string `json:"title"`
	OK     bool   `json:"ok"`
	Detail string `json:"detail,omitempty"`
}

// ErrSignIn means the platform did not accept the reader's sign-in.
var ErrSignIn = errors.New("the platform refused the sign-in")

// ── where the sign-in comes from ────────────────────────────────────────

var (
	envName  = regexp.MustCompile(`^[A-Z0-9]+(_[A-Z0-9]+)*$`)
	fileName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]*$`)
)

// EnvPrefix is how the names of a workspace's variables begin. Without it one
// workspace could name the secret of another, or one of this service.
func EnvPrefix(workspace string) string {
	return "NHI_READER_" + strings.ToUpper(strings.ReplaceAll(workspace, "-", "_")) + "__"
}

// WriterPrefix is the same for the access of the one-click fix.
func WriterPrefix(workspace string) string {
	return "NHI_FIXER_" + strings.TrimPrefix(EnvPrefix(workspace), "NHI_READER_")
}

// CheckRef refuses names of secrets that do not belong to the workspace.
func CheckRef(workspace, ref string) error { return checkRef(EnvPrefix(workspace), ref) }

// CheckWriterRef does so for the access of the one-click fix, which only this
// service uses.
func CheckWriterRef(workspace, ref string) error {
	if kind, _, _ := strings.Cut(ref, ":"); kind != "env" && kind != "file" {
		return errors.New("start with env: or file:. Never enter the secret itself")
	}
	return checkRef(WriterPrefix(workspace), ref)
}

func checkRef(prefix, ref string) error {
	kind, name, _ := strings.Cut(ref, ":")
	switch kind {
	case "env":
		rest, ok := strings.CutPrefix(name, prefix)
		if !ok || !envName.MatchString(rest) {
			return fmt.Errorf("the variable must be named %sSOMETHING, in capitals", prefix)
		}
	case "file":
		if !fileName.MatchString(name) {
			return errors.New("use only the name of the file, such as file:kubernetes-token")
		}
	case "vault", "aws-sm", "azure-kv", "gcp-sm": // read by the separate collector, which has its own rights
		if name == "" || len(ref) > 512 {
			return errors.New("the path of the secret is missing")
		}
	case "":
		return errors.New("name the place where the sign-in is kept")
	default:
		return errors.New("start with env:, file:, vault:, aws-sm:, azure-kv: or gcp-sm:. Never enter the secret itself")
	}
	return nil
}

func (t Target) secret() (string, error) {
	check := CheckRef
	if t.Writer {
		check = CheckWriterRef
	}
	if err := check(t.Workspace, t.Ref); err != nil {
		return "", err
	}
	kind, name, _ := strings.Cut(t.Ref, ":")
	switch kind {
	case "env":
		if v := strings.TrimSpace(os.Getenv(name)); v != "" {
			return v, nil
		}
		return "", fmt.Errorf("the variable %s is not set on the server", name)
	case "file":
		b, err := os.ReadFile(filepath.Join(t.SecretDir, t.Workspace, name))
		if err != nil || len(bytes.TrimSpace(b)) == 0 {
			return "", fmt.Errorf("the file %s is missing or empty in the secret folder of this workspace", name)
		}
		return strings.TrimSpace(string(b)), nil
	}
	return "", fmt.Errorf("this service reads env: and file: only. %s: is for the separate collector", kind)
}

// ── where the reader may go ─────────────────────────────────────────────

func blocked(a netip.Addr, private bool) string {
	a = a.Unmap()
	switch {
	case !a.IsValid(), a.IsUnspecified(), a.IsMulticast(), a.IsLinkLocalUnicast(), a.IsInterfaceLocalMulticast():
		return "this address cannot be used"
	case a == netip.MustParseAddr("fd00:ec2::254"), a == netip.MustParseAddr("100.100.100.200"):
		return "this address cannot be used"
	case (a.IsLoopback() || a.IsPrivate() || netip.MustParsePrefix("100.64.0.0/10").Contains(a)) && !private:
		return "this address is in a private network. The operator of this service can allow that with NHI_PRIVATE_ENDPOINTS=true"
	}
	return ""
}

// CheckAddress refuses addresses that cannot belong to the platform.
func CheckAddress(platform, endpoint string, private bool) error {
	if platform == "kafka" { // host:port, one or more
		if endpoint == "" || strings.ContainsAny(endpoint, " /") {
			return errors.New("enter the brokers as host:port, separated by commas")
		}
		return nil
	}
	u, err := url.Parse(endpoint)
	if err != nil || u.Host == "" {
		return errors.New("enter the full address, for example " + catalog.ByKey(platform).Endpoint)
	}
	if platform == "postgres" {
		if u.Scheme != "postgres" && u.Scheme != "postgresql" {
			return errors.New("the address begins with postgres://")
		}
	} else if u.Scheme != "https" && !(u.Scheme == "http" && private) {
		return errors.New("the address has to begin with https://")
	}
	if a, err := netip.ParseAddr(u.Hostname()); err == nil {
		if why := blocked(a, private); why != "" {
			return errors.New(why)
		}
	}
	return nil
}

// dialer looks at the address after the name was resolved, so a name that
// points somewhere else a second later does not get around the rule.
func (t Target) dialer() *net.Dialer {
	return &net.Dialer{Timeout: 10 * time.Second, Control: func(_, address string, _ syscall.RawConn) error {
		ap, err := netip.ParseAddrPort(address)
		if err != nil {
			return err
		}
		if why := blocked(ap.Addr(), t.Private); why != "" {
			return errors.New(why)
		}
		return nil
	}}
}

func (t Target) tls() (*tls.Config, error) {
	cfg := &tls.Config{MinVersion: tls.VersionTLS12}
	if f, _ := t.Settings["ca_file"].(string); f != "" {
		if err := CheckRef(t.Workspace, "file:"+f); err != nil {
			return nil, err
		}
		pem, err := os.ReadFile(filepath.Join(t.SecretDir, t.Workspace, f))
		if err != nil {
			return nil, fmt.Errorf("the certificate file %s is missing", f)
		}
		cfg.RootCAs = x509.NewCertPool()
		if !cfg.RootCAs.AppendCertsFromPEM(pem) {
			return nil, fmt.Errorf("%s holds no certificate", f)
		}
	}
	return cfg, nil
}

// Hand is what the one-click fix needs from here: the sign-in and a way to the
// platform that keeps to the same rules about addresses and certificates.
func (t Target) Hand() (string, *http.Client, error) {
	secret, err := t.secret()
	if err != nil {
		return "", nil, err
	}
	if err := CheckAddress(t.Platform, t.Endpoint, t.Private); err != nil {
		return "", nil, err
	}
	c, err := t.client()
	if err != nil {
		return "", nil, err
	}
	return secret, c.http, nil
}

// Database is the same for PostgreSQL, with a session that may write.
func (t Target) Database(ctx context.Context) (*pgx.Conn, error) {
	secret, err := t.secret()
	if err != nil {
		return nil, err
	}
	if err := CheckAddress(t.Platform, t.Endpoint, t.Private); err != nil {
		return nil, err
	}
	r, err := newPostgres(t, secret)
	if err != nil {
		return nil, err
	}
	p := r.(*postgres)
	delete(p.cfg.RuntimeParams, "default_transaction_read_only")
	p.cfg.RuntimeParams["application_name"] = "nhi-fixer"
	return p.open(ctx)
}

// Reach words a network failure for a person.
func Reach(err error) error { return reach(err) }

// client asks one platform over HTTP.
type client struct {
	base string
	http *http.Client
	head http.Header
	user string
	pass string
}

func (t Target) client() (*client, error) {
	cfg, err := t.tls()
	if err != nil {
		return nil, err
	}
	return &client{base: strings.TrimRight(t.Endpoint, "/"), head: http.Header{"Accept": {"application/json"}, "User-Agent": {"nhi-reader"}},
		http: &http.Client{Timeout: 60 * time.Second, Transport: &http.Transport{DialContext: t.dialer().DialContext, TLSClientConfig: cfg, MaxIdleConnsPerHost: 4, ForceAttemptHTTP2: true},
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}, nil // a redirect could carry the sign-in elsewhere
}

type status struct {
	Code int
	Path string
}

func (e *status) Error() string { return fmt.Sprintf("%s answered %d", e.Path, e.Code) }
func (e *status) Unwrap() error {
	if e.Code == 401 {
		return ErrSignIn
	}
	return nil
}

func code(err error) int {
	var s *status
	if errors.As(err, &s) {
		return s.Code
	}
	return 0
}

func (c *client) do(ctx context.Context, method, path string, head http.Header, body, v any) error {
	var in io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return err
		}
		in = bytes.NewReader(b)
	}
	r, err := http.NewRequestWithContext(ctx, method, c.base+path, in)
	if err != nil {
		return err
	}
	for _, h := range []http.Header{c.head, head} {
		for k, l := range h {
			r.Header[k] = l
		}
	}
	if body != nil {
		r.Header.Set("Content-Type", "application/json")
	}
	if c.user != "" {
		r.SetBasicAuth(c.user, c.pass)
	}
	res, err := c.http.Do(r)
	if err != nil {
		return reach(err)
	}
	defer res.Body.Close()
	short, _, _ := strings.Cut(path, "?")
	if res.StatusCode != 200 {
		return &status{res.StatusCode, short}
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 64<<20)).Decode(v); err != nil {
		return fmt.Errorf("%s did not answer with JSON", short)
	}
	return nil
}

func (c *client) get(ctx context.Context, path string, v any) error {
	return c.do(ctx, http.MethodGet, path, nil, nil, v)
}

// reach words a network failure without the address book of the error chain.
func reach(err error) error {
	var dns *net.DNSError
	var cert *tls.CertificateVerificationError
	var ue *url.Error
	switch {
	case errors.As(err, &dns):
		return fmt.Errorf("the name %s could not be found", dns.Name)
	case errors.As(err, &cert):
		return errors.New("the certificate of the platform is not trusted. Add its CA file to the connection")
	case errors.Is(err, context.DeadlineExceeded):
		return errors.New("the platform did not answer in time")
	case errors.As(err, &ue):
		return fmt.Errorf("no connection: %w", ue.Err)
	}
	return fmt.Errorf("no connection: %w", err)
}

func fingerprint(secret string) string {
	if secret == "" {
		return ""
	}
	h := sha256.Sum256([]byte(secret))
	return hex.EncodeToString(h[:])
}

func pair(secret, what string) (string, string, error) {
	u, p, ok := strings.Cut(secret, ":")
	if !ok || u == "" || p == "" {
		return "", "", fmt.Errorf("the secret has to be stored as %s", what)
	}
	return u, p, nil
}

// machine guesses from its name whether an account belongs to a program.
var machine = regexp.MustCompile(`(?i)(^|[-_.])(svc|service|bot|automation|robot|ci|cd|deploy(er)?|system|app|api|jenkins|sync|backup|monitor(ing)?|runner|integration|agent)([-_.0-9]|$)`)

// ── reading ─────────────────────────────────────────────────────────────

// Result of reading a platform.
type Result struct {
	Batch    *ingest.Batch
	Complete bool
	Missing  []string // what could not be read, in words
}

func (r *Result) skip(what string, err error) { r.Missing = append(r.Missing, what+": "+err.Error()) }

type reader interface {
	// check signs in and says who the reader is.
	check(ctx context.Context) (string, error)
	read(ctx context.Context, out *Result) error
}

func open(t Target) (reader, error) {
	secret, err := t.secret()
	if err != nil {
		return nil, err
	}
	if err := CheckAddress(t.Platform, t.Endpoint, t.Private); err != nil {
		return nil, err
	}
	if t.Platform == "postgres" {
		return newPostgres(t, secret)
	}
	c, err := t.client()
	if err != nil {
		return nil, err
	}
	switch t.Platform {
	case "kubernetes":
		c.head.Set("Authorization", "Bearer "+secret)
		return &kubernetes{c}, nil
	case "kong":
		c.head.Set("Kong-Admin-Token", secret)
		if t.Scope != "" && t.Scope != "default" {
			c.base += "/" + url.PathEscape(t.Scope)
		}
		return &kong{c}, nil
	case "vault":
		c.head.Set("X-Vault-Token", secret)
		return &vault{c}, nil
	case "jenkins":
		if c.user, c.pass, err = pair(secret, "user:token"); err != nil {
			return nil, err
		}
		return &jenkins{c}, nil
	case "rabbitmq":
		if c.user, c.pass, err = pair(secret, "user:password"); err != nil {
			return nil, err
		}
		return &rabbitmq{c}, nil
	}
	return nil, fmt.Errorf("%s is read by the separate collector", t.Platform)
}

// Read reads everything there is to read.
func Read(ctx context.Context, t Target) (*Result, error) {
	r, err := open(t)
	if err != nil {
		return nil, err
	}
	if _, err := r.check(ctx); err != nil {
		return nil, err
	}
	out := &Result{Batch: &ingest.Batch{}}
	if err := r.read(ctx, out); err != nil {
		return nil, err
	}
	out.Complete = len(out.Missing) == 0
	return out, nil
}

// Check tries a connection step by step and stops at the first problem.
func Check(ctx context.Context, t Target) []Step {
	p := catalog.ByKey(t.Platform)
	steps := []Step{}
	add := func(title string, err error, detail string) bool {
		if err != nil {
			detail = err.Error()
		}
		if detail != "" {
			if head, _, _ := strings.Cut(detail, " "); !strings.Contains(head, ":") { // an address or a reference stays as it is
				detail = strings.ToUpper(detail[:1]) + detail[1:]
			}
		}
		steps = append(steps, Step{title, err == nil, detail})
		return err == nil
	}
	if !add("The address looks right", CheckAddress(t.Platform, t.Endpoint, t.Private), t.Endpoint) || !add("The name of the secret is allowed", CheckRef(t.Workspace, t.Ref), t.Ref) {
		return steps
	}
	if !p.Collect {
		add("Reading", nil, p.Name+" is read by the separate collector. It tries the sign-in on its first run.")
		return steps
	}
	_, err := t.secret()
	if !add("The secret can be found", err, "") {
		return steps
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	r, err := open(t)
	if !add("The settings are complete", err, "") {
		return steps
	}
	who, err := r.check(ctx)
	if !add("Signing in works", err, who) {
		return steps
	}
	out := &Result{Batch: &ingest.Batch{}}
	if err := r.read(ctx, out); err != nil {
		add("Reading works", err, "")
		return steps
	}
	b := out.Batch
	add("Reading works", nil, fmt.Sprintf("%d identities, %d credentials, %d roles, %d resources", len(b.Principals), len(b.Credentials), len(b.Roles), len(b.Resources)))
	for _, m := range out.Missing {
		add("One part cannot be read", errors.New(m), "")
	}
	return steps
}
