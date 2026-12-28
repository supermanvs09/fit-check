// Package fixer carries out reviewed fixes on platforms. It is the only part
// of this service that changes anything outside, so it is small on purpose:
//
//   - it knows a short list of changes and nothing else,
//   - it signs in with an access of its own, never with that of the reader,
//   - it looks before it changes, writes down what was there, and looks again,
//   - it does nothing without a plan that enough people have approved.
package fixer

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/deepalgorithms/nhi/internal/connectors"
)

// Job is one change to one object. It is written when the plan is made and
// does not change after the review.
type Job struct {
	Action    string   `json:"action"`
	Platform  string   `json:"platform"`
	ID        string   `json:"id"` // ours, of the object
	Native    string   `json:"native_id"`
	Name      string   `json:"name"`
	Type      string   `json:"type"`
	Region    string   `json:"region,omitempty"`
	Scope     string   `json:"scope,omitempty"`      // the account, cluster or server
	Owner     string   `json:"owner_id,omitempty"`   // who holds the credential
	OwnerName string   `json:"owner_name,omitempty"` // its name
	Actions   []string `json:"actions,omitempty"`    // what is denied
	Targets   []string `json:"targets,omitempty"`    // where it is denied
}

// State is what was there before, as much as is needed to put it back. It
// never holds a secret.
type State map[string]any

// Trace writes down one call to the platform and the number it was given there.
type Trace func(what, request string)

// ErrSame means that the platform was as it should be already.
var ErrSame = errors.New("it was like this already")

// hand changes one kind of platform.
type hand interface {
	// check tries the access without changing anything.
	check(ctx context.Context) []connectors.Step
	// do makes the change. keep has to store the state from before; when it
	// fails, nothing may be changed.
	do(ctx context.Context, j Job, keep func(State) error, log Trace) error
	undo(ctx context.Context, j Job, before State, log Trace) error
}

func open(ctx context.Context, t connectors.Target) (hand, error) {
	t.Writer = true
	switch t.Platform {
	case "aws":
		return openAWS(ctx, t)
	case "postgres":
		return &database{t}, nil
	case "kubernetes", "entra", "okta", "vault", "rabbitmq", "kong":
		return openHTTP(t)
	}
	return nil, fmt.Errorf("nothing can be changed on %s from here", t.Platform)
}

// Check tries the access of a connection step by step.
func Check(ctx context.Context, t connectors.Target) []connectors.Step {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	h, err := open(ctx, t)
	if err != nil {
		return []connectors.Step{failed("The settings are complete", err)}
	}
	return append([]connectors.Step{{Title: "The settings are complete", OK: true}}, h.check(ctx)...)
}

func failed(title string, err error) connectors.Step {
	return connectors.Step{Title: title, Detail: sentence(err.Error())}
}

func sentence(s string) string {
	if r := []rune(s); len(r) > 0 && r[0] >= 'a' && r[0] <= 'z' && !strings.Contains(strings.SplitN(s, " ", 2)[0], ":") {
		r[0] -= 32
		return string(r)
	}
	return s
}

// OK says whether every step of a check went well.
func OK(steps []connectors.Step) bool {
	return len(steps) > 0 && !slices.ContainsFunc(steps, func(s connectors.Step) bool { return !s.OK })
}

func words(v any) []string {
	out := []string{}
	switch l := v.(type) {
	case []string:
		return l
	case []any:
		for _, x := range l {
			if s, ok := x.(string); ok {
				out = append(out, s)
			}
		}
	case string: // RabbitMQ before 3.9 answers with one text
		for _, s := range strings.Split(l, ",") {
			if s = strings.TrimSpace(s); s != "" {
				out = append(out, s)
			}
		}
	}
	return out
}

// ── platforms with an HTTP interface ────────────────────────────────────

type web struct {
	t    connectors.Target
	http *http.Client
	base string
	head http.Header
	user string
	pass string
}

type answer struct {
	Code int
	What string
	Why  string
}

func (e *answer) Error() string {
	switch e.Code {
	case 401:
		return "the platform refused the sign-in"
	case 403:
		return e.What + ": the access is not allowed to do this" + e.Why
	case 404:
		return e.What + ": it does not exist on the platform any more"
	}
	return fmt.Sprintf("%s: the platform answered %d%s", e.What, e.Code, e.Why)
}

func gone(err error) bool {
	var a *answer
	return errors.As(err, &a) && a.Code == 404
}

// ask makes one call. out may be nil. The number of the call comes back, when
// the platform gives one, so that both logs can be compared.
func (w *web) ask(ctx context.Context, what, method, path string, body, out any, head ...string) (string, error) {
	var in io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return "", err
		}
		in = bytes.NewReader(b)
	}
	at := path
	if !strings.HasPrefix(path, "https://") && !strings.HasPrefix(path, "http://") {
		at = w.base + path
	}
	r, err := http.NewRequestWithContext(ctx, method, at, in)
	if err != nil {
		return "", err
	}
	for k, v := range w.head {
		r.Header[k] = v
	}
	r.Header.Set("Accept", "application/json")
	r.Header.Set("User-Agent", "nhi-fixer")
	if body != nil {
		r.Header.Set("Content-Type", "application/json")
	}
	for i := 0; i+1 < len(head); i += 2 {
		r.Header.Set(head[i], head[i+1])
	}
	if w.user != "" {
		r.SetBasicAuth(w.user, w.pass)
	}
	res, err := w.http.Do(r)
	if err != nil {
		return "", connectors.Reach(err)
	}
	defer res.Body.Close()
	id := ""
	for _, k := range []string{"Request-Id", "X-Okta-Request-Id", "X-Kong-Request-Id", "Audit-Id"} {
		if id = res.Header.Get(k); id != "" {
			break
		}
	}
	b, _ := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	if res.StatusCode < 200 || res.StatusCode > 299 {
		return id, &answer{res.StatusCode, what, reason(b)}
	}
	if out != nil {
		if err := json.Unmarshal(b, out); err != nil {
			return id, fmt.Errorf("%s: the answer could not be read", what)
		}
	}
	return id, nil
}

// reason is the sentence a platform gives with a refusal. Only the fields that
// are known to hold one are used, so that nothing else ends up in the log.
func reason(b []byte) string {
	var v struct {
		Message string          `json:"message"`
		Summary string          `json:"errorSummary"`
		Reason  string          `json:"reason"`
		Error   json.RawMessage `json:"error"`
	}
	if json.Unmarshal(b, &v) != nil {
		return ""
	}
	s := v.Message
	if s == "" {
		s = v.Summary
	}
	if s == "" {
		var in struct {
			Message string `json:"message"`
		}
		if json.Unmarshal(v.Error, &in) == nil {
			s = in.Message
		}
	}
	if s == "" {
		s = v.Reason
	}
	if s == "" {
		return ""
	}
	if r := []rune(s); len(r) > 300 {
		s = string(r[:299]) + "…"
	}
	return ". It said: " + s
}

// loginHost is where Entra ID gives out tokens. Tests replace it.
var loginHost = "https://login.microsoftonline.com"

func openHTTP(t connectors.Target) (hand, error) {
	secret, c, err := t.Hand()
	if err != nil {
		return nil, err
	}
	w := &web{t: t, http: c, base: strings.TrimRight(t.Endpoint, "/"), head: http.Header{}}
	pair := func(what string) error {
		u, p, ok := strings.Cut(secret, ":")
		if !ok || u == "" || p == "" {
			return fmt.Errorf("the secret has to be stored as %s", what)
		}
		w.user, w.pass = u, p
		return nil
	}
	switch t.Platform {
	case "kubernetes":
		w.head.Set("Authorization", "Bearer "+secret)
		return &cluster{w}, nil
	case "okta":
		w.head.Set("Authorization", "SSWS "+secret)
		return &okta{w}, nil
	case "vault":
		w.head.Set("X-Vault-Token", secret)
		return &vault{w}, nil
	case "kong":
		w.head.Set("Kong-Admin-Token", secret)
		if t.Scope != "" && t.Scope != "default" {
			w.base += "/" + url.PathEscape(t.Scope)
		}
		return &kong{w}, nil
	case "rabbitmq":
		return &rabbit{w}, pair("user:password")
	}
	if err := pair("client ID:client secret"); err != nil {
		return nil, err
	}
	id, key := w.user, w.pass
	w.user, w.pass = "", ""
	return &entra{web: w, id: id, key: key}, nil
}
