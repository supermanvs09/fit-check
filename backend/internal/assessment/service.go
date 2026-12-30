package assessment

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/web"
)

// Calls to the assessment service. Every path is put together here from
// checked parts, and every body is read and written anew: nothing a browser
// sends is passed on as an address.

// The words for people. What really went wrong goes to the log.
const (
	timedOut    = "The analysis service did not answer in time. Please try again in a few minutes."
	unavailable = "The analysis service cannot be reached right now. Please try again in a few minutes. If it goes on, tell your administrator."
	tooLarge    = "An upload can be at most 5 GB. Split the logs into smaller uploads and try again."
)

func failure(status int, code, words string) *web.Error { return web.Refuse(status, code, "%s", words) }

// send calls the service. The answer is open and has to be closed.
func (h *Handler) send(ctx context.Context, method, path string, q url.Values, body io.Reader, contentType string, length int64) (*http.Response, error) {
	if h.service == "" {
		return nil, failure(503, "ASSESSMENT_SERVICE_NOT_CONFIGURED", "The analysis service is not connected, so cases can only be read. Your administrator connects it with NHI_ASSESSMENT_SERVICE_URL.")
	}
	at := h.service + path
	if len(q) > 0 {
		at += "?" + q.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, method, at, body)
	if err != nil {
		return nil, err
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	if length > 0 {
		req.ContentLength = length
	}
	req.Header.Set("Accept", "application/json, */*")
	resp, err := h.client.Do(req)
	if err == nil {
		return resp, nil
	}
	var over *http.MaxBytesError
	switch {
	case errors.As(err, &over):
		return nil, failure(413, "UPLOAD_TOO_LARGE", tooLarge)
	case errors.Is(err, context.DeadlineExceeded):
		return nil, failure(504, "ASSESSMENT_SERVICE_TIMEOUT", timedOut)
	case errors.Is(err, context.Canceled):
		return nil, err // the browser went away
	}
	slog.Error("assessment: service call", "method", method, "path", path, "err", err)
	return nil, failure(502, "ASSESSMENT_SERVICE_UNAVAILABLE", unavailable)
}

// refused is what an answer that is no success means to a person.
func refused(path string, resp *http.Response) error {
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	said := strings.TrimSpace(string(raw))
	slog.Warn("assessment: service refused", "path", path, "status", resp.StatusCode, "body", said[:min(len(said), 300)])
	status := resp.StatusCode
	switch {
	case status == 504:
		return failure(504, "ASSESSMENT_SERVICE_TIMEOUT", timedOut)
	case status == 401 || status == 403 || status >= 500 && !json.Valid(raw):
		// something in front of the service; and to a browser 401 would mean that its own session has ended
		return failure(502, "ASSESSMENT_SERVICE_UNAVAILABLE", unavailable)
	case status >= 500: // its words here are those of a crash
		text := "The analysis service could not do this. Please try again. If it goes on, tell your administrator."
		if strings.Contains(path, "/uploads") {
			text = "The file could not be stored in Amazon S3. Please try again. If it goes on, tell your administrator."
		}
		return failure(status, "ASSESSMENT_SERVICE_ERROR", text)
	}
	var data any
	if json.Unmarshal(raw, &data) != nil {
		data = said
	}
	e := failure(status, "ASSESSMENT_SERVICE_ERROR", reason(data, status))
	e.Data = data
	return e
}

// reason is the reason the service gives, as a sentence.
func reason(data any, status int) string {
	if m, ok := data.(obj); ok {
		if d, ok := m["detail"].(obj); ok {
			m = d
		}
		for _, k := range []string{"error", "detail", "message"} {
			if s, _ := m[k].(string); strings.TrimSpace(s) != "" {
				return sentence(s)
			}
		}
	}
	if s, _ := data.(string); strings.TrimSpace(s) != "" && len(s) < 300 && !strings.HasPrefix(strings.TrimSpace(s), "<") {
		return sentence(s)
	}
	return "The analysis service could not do this (" + strconv.Itoa(status) + "). Please try again."
}

func sentence(s string) string {
	r := []rune(strings.TrimSpace(s))
	r[0] = unicode.ToUpper(r[0])
	if !strings.ContainsRune(".!?", r[len(r)-1]) {
		r = append(r, '.')
	}
	return string(r)
}

// call sends v as JSON, if there is one, and reads the answer as JSON.
func (h *Handler) call(ctx context.Context, method, path string, q url.Values, v any, most time.Duration) (any, error) {
	ctx, cancel := context.WithTimeout(ctx, most)
	defer cancel()
	var body io.Reader
	kind := ""
	if v != nil {
		raw, err := json.Marshal(v)
		if err != nil {
			return nil, err
		}
		body, kind = bytes.NewReader(raw), "application/json"
	}
	resp, err := h.send(ctx, method, path, q, body, kind, 0)
	if err != nil {
		return nil, err
	}
	return answer(path, resp)
}

func answer(path string, resp *http.Response) (any, error) {
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		return nil, refused(path, resp)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
	if err != nil {
		slog.Error("assessment: service answer", "path", path, "err", err)
		return nil, failure(502, "ASSESSMENT_SERVICE_UNAVAILABLE", unavailable)
	}
	var data any
	if len(bytes.TrimSpace(raw)) > 0 && json.Unmarshal(raw, &data) != nil {
		slog.Error("assessment: the service did not answer with JSON", "path", path)
		return nil, failure(502, "ASSESSMENT_SERVICE_UNAVAILABLE", unavailable)
	}
	return data, nil
}

func forCase(cid string) string { return "/api/cases/" + cid }

// notInExample: the example company has no logs that could be read.
func notInExample(c *web.Ctx) error {
	if c.InExample() {
		return web.Refuse(409, "EXAMPLE_WORKSPACE", "This is the example company. Go back to your own workspace to work with your own logs.")
	}
	return nil
}

// ── cases ───────────────────────────────────────────────────────────────

// Create starts a case: {"name"}. Which company it is for is ours to say.
func (h *Handler) Create(c *web.Ctx) (any, error) {
	var in struct {
		Name string `json:"name"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	if in.Name = strings.TrimSpace(in.Name); in.Name == "" || len(in.Name) > 200 {
		return nil, web.Bad("Enter a case name of 1 to 200 characters")
	}
	if err := notInExample(c); err != nil {
		return nil, err
	}
	out, err := h.call(c, "POST", "/api/cases", nil, obj{"name": in.Name, "client": c.Tenant.Schema.String()}, time.Minute)
	if err != nil {
		return nil, err
	}
	made, _ := out.(obj)
	id := ""
	for _, k := range []string{"id", "case_id"} {
		if s, _ := made[k].(string); s != "" && id == "" {
			id = s
		}
	}
	h.did(c, "opened", id, in.Name, nil)
	return obj{"id": id, "name": in.Name}, nil
}

// How long a delete may take, and how often it is looked after.
var (
	deleteLimit = 15 * time.Minute
	deleteCheck = 3 * time.Second
)

// Delete removes a case. One with millions of events takes minutes, longer
// than a browser waits, so the work goes on by itself and this answers
// {"state": "deleting"} after a while. Asking again joins the running delete.
func (h *Handler) Delete(c *web.Ctx, cid string) (any, error) {
	if err := notInExample(c); err != nil {
		return nil, err
	}
	key := c.Tenant.Schema.String() + "|" + cid
	done := h.deleting.DoChan(key, func() (any, error) {
		name := h.caseName(c, cid)
		ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Context), deleteLimit)
		defer cancel()
		wait := func() bool {
			select {
			case <-time.After(deleteCheck):
				return true
			case <-ctx.Done():
				return false
			}
		}
		for {
			_, err := h.call(ctx, "DELETE", forCase(cid), nil, nil, deleteLimit)
			var e *web.Error
			errors.As(err, &e)
			switch {
			case err == nil:
			case e != nil && e.Status == 409 && strings.Contains(strings.ToLower(e.Message), "still being saved") && wait():
				continue // an upload to the case has to end first
			case e != nil && e.Status == 504 && ctx.Err() == nil:
				// Something in between gave up waiting, not the service. The row of the case goes together with its events, so without it all is gone.
				for {
					var x int
					gone := h.read(ctx, cid, func(tx pgx.Tx) error {
						return one(ctx, tx, c.SQL("SELECT 1 FROM {awsca_cases} WHERE case_id = $1"), cid).Scan(&x)
					})
					if errors.Is(gone, pgx.ErrNoRows) {
						err = nil
						break
					}
					if !wait() {
						return nil, err
					}
				}
			default:
				return nil, err
			}
			h.summaries.Delete(key)
			h.did(c, "deleted", cid, name, nil)
			return obj{"state": "deleted"}, nil
		}
	})
	giveUp := time.NewTimer(patience)
	defer giveUp.Stop()
	select {
	case r := <-done:
		return r.Val, r.Err
	case <-giveUp.C:
		return obj{"state": "deleting"}, nil
	case <-c.Done():
		return nil, c.Err()
	}
}

// ── the analysis and what people decide ─────────────────────────────────

// Analyze reads every file that waits, then runs the analysis.
func (h *Handler) Analyze(c *web.Ctx, cid string) (any, error) {
	if err := notInExample(c); err != nil {
		return nil, err
	}
	out, err := h.call(c, "POST", forCase(cid)+"/analyze", nil, nil, time.Minute)
	if err == nil {
		h.did(c, "analysed", cid, h.caseName(c, cid), nil)
	}
	return out, err
}

// Progress is how far the analysis is.
func (h *Handler) Progress(c *web.Ctx, cid string) (any, error) {
	if h.service == "" || c.InExample() {
		return obj{"state": "idle"}, nil // nobody could have started one from here
	}
	return h.call(c, "GET", forCase(cid)+"/analyze/status", nil, nil, 30*time.Second)
}

var decisions = map[string]bool{"open": true, "confirmed": true, "benign": true, "false_positive": true}

// Review keeps what a person decided about a finding: {"status", "note"}.
func (h *Handler) Review(c *web.Ctx, cid string) (any, error) {
	id, err := strconv.ParseInt(c.R.PathValue("id"), 10, 64)
	if err != nil {
		return nil, web.Missing("FINDING_NOT_FOUND", "This finding was not found. It may have been replaced by a newer analysis.")
	}
	var in struct {
		Status string `json:"status"`
		Note   string `json:"note"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	if in.Note = strings.TrimSpace(in.Note); !decisions[in.Status] || len(in.Note) > 4000 {
		return nil, web.Bad("The decision is open, confirmed, benign or false_positive, with a note of at most 4,000 characters")
	}
	if c.InExample() {
		err = exampleReview(c, cid, id, in.Status, in.Note)
	} else {
		_, err = h.call(c, "PUT", forCase(cid)+"/findings/"+strconv.FormatInt(id, 10)+"/review", nil, in, time.Minute)
	}
	if err != nil {
		return nil, err
	}
	h.did(c, "reviewed", cid, h.caseName(c, cid), obj{"finding": id, "status": in.Status})
	return obj{"id": strconv.FormatInt(id, 10), "status": in.Status}, nil
}

// SaveAccounts replaces the names of the accounts: {"accounts": [{"id", "name"}]}.
func (h *Handler) SaveAccounts(c *web.Ctx, cid string) (any, error) {
	in := struct {
		Accounts []account `json:"accounts"`
	}{Accounts: []account{}}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	if len(in.Accounts) > 1000 {
		return nil, web.Bad("At most 1,000 accounts")
	}
	for _, a := range in.Accounts {
		if strings.TrimSpace(a.ID) == "" || len(a.ID) > 64 || len(a.Name) > 200 {
			return nil, web.Bad("Each account needs its number and a name of at most 200 characters")
		}
	}
	return h.keep(c, cid, "accounts_named", obj{"count": len(in.Accounts)}, func() error { return exampleSetting(c, cid, "our_accounts", in.Accounts) }, "PUT", "/accounts", in)
}

// Admins lists the identities whose administration is expected.
func (h *Handler) Admins(c *web.Ctx, cid string) (any, error) {
	if c.InExample() {
		return exampleAdmins(c, cid)
	}
	out, err := h.call(c, "GET", forCase(cid)+"/admins", nil, nil, 30*time.Second)
	if err != nil {
		return nil, err
	}
	if m, ok := out.(obj); ok {
		out = m["admins"]
	}
	l, _ := out.([]any)
	return obj{"admins": words(l)}, nil
}

// SaveAdmins replaces that list: {"admins": ["arn:…" or a name]}.
func (h *Handler) SaveAdmins(c *web.Ctx, cid string) (any, error) {
	in := struct {
		Admins []string `json:"admins"`
	}{}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	clean := []string{}
	for _, a := range in.Admins {
		if a = strings.TrimSpace(a); a == "" || len(a) > 2048 {
			return nil, web.Bad("Each entry is an ARN or the name of an identity, of at most 2,048 characters")
		}
		clean = append(clean, a)
	}
	if len(clean) > 500 {
		return nil, web.Bad("At most 500 entries")
	}
	return h.keep(c, cid, "admins_saved", obj{"count": len(clean)}, func() error { return exampleSetting(c, cid, "known_admins", clean) }, "PUT", "/admins", obj{"admins": clean})
}

// Expect adds what is expected from now on: {"rule_id", "actor", "ip", "note"}. An empty field means any.
func (h *Handler) Expect(c *web.Ctx, cid string) (any, error) {
	var in struct {
		Rule  string `json:"rule_id"`
		Actor string `json:"actor"`
		IP    string `json:"ip"`
		Note  string `json:"note"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	in.Rule, in.Actor, in.IP, in.Note = strings.TrimSpace(in.Rule), strings.TrimSpace(in.Actor), strings.TrimSpace(in.IP), strings.TrimSpace(in.Note)
	if in.Rule+in.Actor+in.IP == "" {
		return nil, web.Bad("Say at least which detection, which identity or which address is expected")
	}
	if len(in.Rule) > 200 || len(in.Actor) > 2048 || len(in.IP) > 100 || len(in.Note) > 4000 {
		return nil, web.Bad("One of the fields is too long")
	}
	return h.keep(c, cid, "expected_added", obj{"rule": in.Rule, "identity": in.Actor, "ip": in.IP}, func() error { return exampleExpect(c, cid, in.Rule, in.Actor, in.IP, in.Note) }, "POST", "/allowlist", in)
}

// Unexpect takes an entry off that list.
func (h *Handler) Unexpect(c *web.Ctx, cid string) (any, error) {
	id, err := strconv.ParseInt(c.R.PathValue("id"), 10, 64)
	if err != nil {
		return nil, web.Bad("The entry was not found")
	}
	return h.keep(c, cid, "expected_removed", nil, func() error { return exampleUnexpect(c, cid, id) }, "DELETE", "/allowlist/"+strconv.FormatInt(id, 10), nil)
}

// keep saves a setting: through the service, or in the example company, which has none, directly.
func (h *Handler) keep(c *web.Ctx, cid, action string, details obj, example func() error, method, path string, v any) (any, error) {
	var err error
	if c.InExample() {
		err = example()
	} else {
		_, err = h.call(c, method, forCase(cid)+path, nil, v, time.Minute)
	}
	if err != nil {
		return nil, err
	}
	h.did(c, action, cid, h.caseName(c, cid), details)
	return obj{"saved": true}, nil
}

// ── files that go out ───────────────────────────────────────────────────

var exports = map[string]string{"report": "/report", "case.xlsx": "/export/case.xlsx", "findings.csv": "/export/findings.csv", "findings.json": "/export/findings.json"}

// Export hands out the report (HTML, to print) or a table of the case, as the service makes it.
func (h *Handler) Export(c *web.Ctx, cid string) (any, error) {
	path, ok := exports[c.R.PathValue("name")]
	if !ok {
		return nil, web.Missing("NOT_FOUND", "There is no such file")
	}
	if err := notInExample(c); err != nil {
		return nil, err
	}
	var q url.Values
	if path == "/report" {
		q = url.Values{"download": {"1"}}
	}
	const most = 5 * time.Minute // a large case takes a while to write out
	c.Extend(most + 10*time.Second)
	ctx, cancel := context.WithTimeout(c, most)
	resp, err := h.send(ctx, "GET", forCase(cid)+path, q, nil, "", 0)
	if err != nil {
		cancel()
		return nil, err
	}
	if resp.StatusCode >= 400 {
		defer cancel()
		defer resp.Body.Close()
		return nil, refused(path, resp)
	}
	h.did(c, "exported", cid, h.caseName(c, cid), obj{"file": c.R.PathValue("name")})
	name := "case-" + cid + "-" + c.R.PathValue("name")
	if path == "/report" {
		name += ".html"
	}
	return &web.Stream{Name: name, Type: resp.Header.Get("Content-Type"), Length: resp.ContentLength, Body: resp.Body, Done: cancel}, nil
}
