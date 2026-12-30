// Package web is the HTTP layer every endpoint shares: one response shape,
// strict reading of parameters and bodies, and one place where the tenant and
// the permission of a request are decided.
package web

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"runtime/debug"
	"strconv"
	"strings"
	"time"

	"github.com/deepalgorithms/nhi/internal/authz"
	"github.com/deepalgorithms/nhi/internal/store"
)

// Error is a refusal with a status and a code the console understands.
type Error struct {
	Status  int
	Code    string
	Message string
	Data    any // extra help for the next step, such as the workspaces to choose from
	Wait    int // seconds, for 429
}

func (e *Error) Error() string { return e.Code + ": " + e.Message }

// Refuse makes an Error.
func Refuse(status int, code, format string, args ...any) *Error {
	return &Error{Status: status, Code: code, Message: fmt.Sprintf(format, args...)}
}

// Bad is a 400 for a value the caller sent.
func Bad(format string, args ...any) *Error { return Refuse(400, "INVALID_REQUEST", format, args...) }

// InExample refuses what only makes sense in a real workspace.
func InExample() *Error {
	return Refuse(409, "EXAMPLE_WORKSPACE", "This is the example company. Go back to your own workspace to do this.")
}

// Missing is a 404.
func Missing(code, format string, args ...any) *Error { return Refuse(404, code, format, args...) }

// User is who is asking.
type User struct {
	ID, Email, Name, SessionID string
	Role                       authz.Role
	Home                       string // the workspace the account belongs to
}

// Ctx is one signed-in request. Tenant and User come from the token and the
// registry, never from something the client can set.
type Ctx struct {
	context.Context
	W      http.ResponseWriter
	R      *http.Request
	DB     *store.DB
	Tenant *store.Tenant
	User   User
	// Picked says, once, whether what the person looks at is still what the
	// answer was worked out for. Nil if nothing was assumed.
	Picked func() bool
}

// InExample reports whether the caller looks at the example company and not at
// their own workspace.
func (c *Ctx) InExample() bool { return c.User.Home != "" && c.User.Home != c.Tenant.ID }

// SQL qualifies {tables} with the caller's own schema.
func (c *Ctx) SQL(q string) string { return c.Tenant.Schema.SQL(q) }

// List and One answer a query as JSON.
func (c *Ctx) List(q string, args ...any) (json.RawMessage, error) {
	return store.JSONList(c, c.DB.Pool, c.SQL(q), args...)
}

// One is the first row, or nil.
func (c *Ctx) One(q string, args ...any) (json.RawMessage, error) {
	return store.JSONOne(c, c.DB.Pool, c.SQL(q), args...)
}

// Can reports whether the caller holds a capability.
func (c *Ctx) Can(cp authz.Capability) bool { return authz.Can(c.User.Role, cp) }

// IP is the caller's address.
func (c *Ctx) IP() *netip.Addr { return ClientIP(c.R) }

// File is a download instead of a JSON answer.
type File struct {
	Name, Type string
	Body       []byte
}

// Stream is a download that is passed on while it arrives.
type Stream struct {
	Name, Type string
	Length     int64 // -1 if it is not known
	Body       io.ReadCloser
	Done       func() // called at the end
}

// Send writes the stream out.
func (s *Stream) Send(w http.ResponseWriter) error {
	defer s.Done()
	defer s.Body.Close()
	w.Header().Set("Content-Type", s.Type)
	w.Header().Set("Content-Disposition", `attachment; filename="`+s.Name+`"`)
	if s.Length >= 0 {
		w.Header().Set("Content-Length", strconv.FormatInt(s.Length, 10))
	}
	_, err := io.Copy(w, s.Body)
	return err
}

// Extend gives this one request longer to arrive and to be answered than the
// server gives all others.
func (c *Ctx) Extend(d time.Duration) {
	r, until := http.NewResponseController(c.W), time.Now().Add(d)
	_ = r.SetReadDeadline(until)
	_ = r.SetWriteDeadline(until)
}

type envelope struct {
	Success bool   `json:"success"`
	Message string `json:"message"`
	Data    any    `json:"data"`
}

type failure struct {
	Success bool   `json:"success"`
	Message string `json:"message"`
	Error   string `json:"error"`
	Data    any    `json:"data,omitempty"`
}

// WriteJSON sends v.
func WriteJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// OK sends a success.
func OK(w http.ResponseWriter, message string, data any) {
	WriteJSON(w, http.StatusOK, envelope{true, message, data})
}

// Fail sends any error as a refusal. What went wrong inside is logged, not told.
func Fail(w http.ResponseWriter, r *http.Request, err error, code string) {
	var e *Error
	if errors.As(err, &e) {
		if e.Wait > 0 {
			w.Header().Set("Retry-After", strconv.Itoa(e.Wait))
		}
		WriteJSON(w, e.Status, failure{false, e.Message, e.Code, e.Data})
		return
	}
	if errors.Is(err, context.Canceled) && r.Context().Err() != nil {
		return // the browser has gone
	}
	if store.MissingTable(err) {
		slog.Error("tenant schema incomplete", "path", r.URL.Path, "err", err)
		WriteJSON(w, 503, failure{false, "This workspace is not fully set up yet. Ask your administrator to run the migrations.", "TENANT_NOT_PROVISIONED", nil})
		return
	}
	slog.Error("request failed", "method", r.Method, "path", r.URL.Path, "err", err)
	WriteJSON(w, 500, failure{false, "Something went wrong on our side. Try again.", code, nil})
}

// Body reads a JSON body: at most 1 MB, no unknown fields, one object.
func Body(w http.ResponseWriter, r *http.Request, v any) error {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if err := d.Decode(v); err != nil {
		var tooBig *http.MaxBytesError
		switch {
		case errors.As(err, &tooBig):
			return Refuse(413, "INVALID_REQUEST", "The request is larger than 1 MB")
		case errors.Is(err, io.EOF):
			return Bad("The request body is empty")
		case strings.HasPrefix(err.Error(), "json: unknown field"):
			return Bad("Unknown field %s", strings.TrimPrefix(err.Error(), "json: unknown field "))
		}
		return Bad("The request body is not valid JSON")
	}
	if d.More() {
		return Bad("The request body holds more than one object")
	}
	return nil
}

// Params reads query parameters. Reading one makes it known; Err then refuses
// every parameter that nobody read, so a typo never silently widens a list.
type Params struct {
	values url.Values
	known  map[string]bool
	err    error
}

// Params starts reading the query string of the request.
func (c *Ctx) Params() *Params { return NewParams(c.R) }

// NewParams is Params for a request without a signed-in user.
func NewParams(r *http.Request) *Params {
	v, err := url.ParseQuery(r.URL.RawQuery)
	p := &Params{values: v, known: map[string]bool{}}
	if err != nil {
		p.err = Bad("The query string could not be read")
	}
	return p
}

func (p *Params) raw(name string) string {
	p.known[name] = true
	v := p.values[name]
	if len(v) > 1 {
		p.fail("%s was given more than once", name)
	}
	if len(v) == 0 {
		return ""
	}
	return strings.TrimSpace(v[0])
}

func (p *Params) fail(format string, args ...any) {
	if p.err == nil {
		p.err = Bad(format, args...)
	}
}

// Text is free text of at most 200 characters.
func (p *Params) Text(name string) string {
	s := p.raw(name)
	if len(s) > 200 {
		p.fail("%s is too long", name)
	}
	return s
}

// Enum is one of the values; the first is the default.
func (p *Params) Enum(name string, values ...string) string {
	s := p.raw(name)
	if s == "" {
		return values[0]
	}
	for _, v := range values {
		if v == s {
			return s
		}
	}
	p.fail("%s must be one of %s", name, strings.Join(nonEmpty(values), ", "))
	return values[0]
}

func nonEmpty(in []string) []string {
	var out []string
	for _, v := range in {
		if v != "" {
			out = append(out, v)
		}
	}
	return out
}

// CSV is a comma-separated list of at most 100 values.
func (p *Params) CSV(name string) []string {
	s := p.raw(name)
	if s == "" {
		return nil
	}
	var out []string
	for _, v := range strings.Split(s, ",") {
		if v = strings.TrimSpace(v); v != "" {
			out = append(out, v)
		}
	}
	if len(out) > 100 {
		p.fail("%s holds too many values", name)
	}
	return out
}

// CSVOf is CSV limited to the allowed values.
func (p *Params) CSVOf(name string, allowed ...string) []string {
	out := p.CSV(name)
	for _, v := range out {
		ok := false
		for _, a := range allowed {
			ok = ok || a == v
		}
		if !ok {
			p.fail("%s must be one of %s", name, strings.Join(allowed, ", "))
		}
	}
	return out
}

// Int is a positive whole number, or def when absent.
func (p *Params) Int(name string, def, max int) int {
	s := p.raw(name)
	if s == "" {
		return def
	}
	n, err := strconv.Atoi(s)
	if err != nil || n < 1 {
		p.fail("%s must be a positive whole number", name)
		return def
	}
	if n > max {
		p.fail("%s can be at most %d", name, max)
		return def
	}
	return n
}

// Bool is true, false or nil when absent.
func (p *Params) Bool(name string) *bool {
	switch p.raw(name) {
	case "":
		return nil
	case "true":
		t := true
		return &t
	case "false":
		f := false
		return &f
	}
	p.fail("%s must be true or false", name)
	return nil
}

// Time is an RFC 3339 time or nil.
func (p *Params) Time(name string) *time.Time {
	s := p.raw(name)
	if s == "" {
		return nil
	}
	t, err := time.Parse(time.RFC3339, s)
	if err != nil {
		p.fail("%s must be a time such as 2026-12-28T10:00:00Z", name)
		return nil
	}
	return &t
}

// Days reads a window such as 7d.
func (p *Params) Days(name, def string, allowed ...string) int {
	s := p.raw(name)
	if s == "" {
		s = def
	}
	for _, a := range allowed {
		if a == s {
			n, _ := strconv.Atoi(strings.TrimSuffix(s, "d"))
			return n
		}
	}
	p.fail("%s must be one of %s", name, strings.Join(allowed, ", "))
	return 30
}

// Page is a page of a list.
type Page struct{ Number, Size int }

// Offset is how many rows come before the page.
func (p Page) Offset() int { return (p.Number - 1) * p.Size }

// Info is the pagination block of an answer. more says that there are more
// rows than were counted.
func (p Page) Info(total int, more bool) map[string]any {
	return map[string]any{"page": p.Number, "page_size": p.Size, "total_count": total, "total_pages": (total + p.Size - 1) / p.Size, "more": more}
}

// Page reads page and page_size.
func (p *Params) Page() Page {
	return Page{p.Int("page", 1, 1_000_000), p.Int("page_size", 25, 100)}
}

// Err is the first problem, or the first parameter nobody asked for.
func (p *Params) Err() error {
	if p.err != nil {
		return p.err
	}
	for name := range p.values {
		if !p.known[name] {
			return Bad("Unknown query parameter %q", name)
		}
	}
	return nil
}

// ClientIP is the caller's address as the outermost trusted hop saw it. The
// trusted-proxy middleware has already replaced RemoteAddr where that applies.
func ClientIP(r *http.Request) *netip.Addr {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	a, err := netip.ParseAddr(host)
	if err != nil {
		return nil
	}
	a = a.Unmap()
	return &a
}

// Middleware wraps a handler.
type Middleware func(http.Handler) http.Handler

// Chain applies middlewares, the first outermost.
func Chain(h http.Handler, m ...Middleware) http.Handler {
	for i := len(m) - 1; i >= 0; i-- {
		h = m[i](h)
	}
	return h
}

// Recover answers a crash with a 500 instead of a dropped connection.
func Recover(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if v := recover(); v != nil {
				if v == http.ErrAbortHandler {
					panic(v)
				}
				slog.Error("panic", "path", r.URL.Path, "value", v, "stack", string(debug.Stack()))
				WriteJSON(w, 500, failure{false, "Something went wrong on our side. Try again.", "INTERNAL", nil})
			}
		}()
		next.ServeHTTP(w, r)
	})
}

// Headers sets what every answer carries.
func Headers(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
		h.Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
		h.Set("Cache-Control", "no-store")
		next.ServeHTTP(w, r)
	})
}

// RealIP takes the client address a trusted proxy reports. Without the
// setting the header is ignored, because anybody can send it.
func RealIP(trusted bool) Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if trusted {
				if peer := ClientIP(r); peer != nil && (peer.IsPrivate() || peer.IsLoopback()) {
					if a, err := netip.ParseAddr(strings.TrimSpace(r.Header.Get("X-Real-IP"))); err == nil {
						r.RemoteAddr = netip.AddrPortFrom(a, 0).String()
					}
				}
			}
			next.ServeHTTP(w, r)
		})
	}
}

// CORS lets the listed origins call the API from a browser.
func CORS(origins []string) Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			origin := r.Header.Get("Origin")
			for _, o := range origins {
				if o == origin {
					h := w.Header()
					h.Set("Access-Control-Allow-Origin", o)
					h.Set("Access-Control-Allow-Credentials", "true")
					h.Add("Vary", "Origin")
					if r.Method == http.MethodOptions {
						h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE")
						h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Tenant-Slug")
						h.Set("Access-Control-Max-Age", "600")
						w.WriteHeader(http.StatusNoContent)
						return
					}
				}
			}
			next.ServeHTTP(w, r)
		})
	}
}

type recorder struct {
	http.ResponseWriter
	status int
}

func (r *recorder) WriteHeader(s int) { r.status = s; r.ResponseWriter.WriteHeader(s) }

// Unwrap lets Extend reach the connection.
func (r *recorder) Unwrap() http.ResponseWriter { return r.ResponseWriter }

// Log writes one line per request; the query string can hold names, so it is left out.
func Log(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &recorder{w, 200}
		next.ServeHTTP(rec, r)
		if r.URL.Path == "/api/v1/health" {
			return
		}
		slog.Info("request", "method", r.Method, "path", r.URL.Path, "status", rec.status, "ms", time.Since(start).Milliseconds())
	})
}

// Together runs independent reads next to each other.
func Together(fs ...func() error) error {
	errs := make(chan error, len(fs))
	for _, f := range fs {
		go func() {
			defer func() {
				if p := recover(); p != nil {
					slog.Error("reading", "panic", p)
					errs <- context.Canceled
				}
			}()
			errs <- f()
		}()
	}
	var first error
	for range fs {
		if err := <-errs; err != nil && first == nil {
			first = err
		}
	}
	return first
}
