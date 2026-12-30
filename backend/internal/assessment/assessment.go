// Package assessment is the Threat investigation page. People upload the logs
// of an AWS account to a case; the assessment service of the company reads
// them and works out what happened. That service keeps everything in the
// awsca_* tables in the schema of the company.
//
//   - What the page shows is read straight from those tables. Row security may
//     be on for them: every transaction first says which case it is about, in
//     awsca.case_id, and every query also filters on case_id.
//   - Whatever changes a case (making and deleting it, uploads, the analysis,
//     reviews, reports) goes to the service, which owns the tables, see
//     service.go. It has no sign-in of its own, so it is only reached through
//     here, after ours, and only for a case of the caller's own company.
//
// The schema comes from the session, never from the request.
package assessment

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/sync/singleflight"

	"github.com/deepalgorithms/nhi/internal/audit"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// Handler answers everything below /assessment.
type Handler struct {
	db        *store.DB
	service   string // address of the assessment service; empty: cases can only be read
	client    *http.Client
	summaries sync.Map           // one overview per case, until its files change
	counting  singleflight.Group // one count of a case at a time, for everybody who waits for it
	deleting  singleflight.Group // one delete of a case at a time; it goes on when the browser stops waiting
}

// New makes the handler. service is an address such as http://10.0.0.5:8765.
func New(db *store.DB, service string) *Handler {
	// Without a limit of its own: an upload answers when every file is saved.
	// Each call is bounded by the context it is made with.
	return &Handler{db: db, service: strings.TrimRight(service, "/"), client: &http.Client{}}
}

type obj = map[string]any

var caseID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

var (
	errNoCase   = web.Missing("CASE_NOT_FOUND", "This case was not found. It may have been deleted.")
	errCounting = web.Refuse(503, "ASSESSMENT_COUNTING", "The events of this case are still being counted. The page shows the results when the count is done.")
)

// read runs f in a read-only transaction that is about one case, or "*", which
// the row security allows for the list of cases only. The setting ends with
// the transaction, so a connection never carries it on.
func (h *Handler) read(ctx context.Context, cid string, f func(pgx.Tx) error) error {
	if cid != "*" && !caseID.MatchString(cid) {
		return errNoCase
	}
	// Both in one trip to the database. The id can hold nothing but letters, digits, - and _.
	tx, err := h.db.Pool.BeginTx(ctx, pgx.TxOptions{BeginQuery: "BEGIN READ ONLY; SELECT set_config('awsca.case_id', '" + cid + "', true)"})
	if err != nil {
		return err
	}
	// Nobody waits for the end of a transaction that changed nothing.
	defer func() { go func() { _ = tx.Rollback(context.WithoutCancel(ctx)) }() }()
	return f(tx)
}

func query(ctx context.Context, tx pgx.Tx, sql string, args ...any) (pgx.Rows, error) {
	return tx.Query(ctx, sql, store.Direct(args)...)
}

func one(ctx context.Context, tx pgx.Tx, sql string, args ...any) pgx.Row {
	return tx.QueryRow(ctx, sql, store.Direct(args)...)
}

// each reads all rows of a query. scan is called once per row.
func each(rows pgx.Rows, err error, scan func(pgx.Rows) error) error {
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		if err := scan(rows); err != nil {
			return err
		}
	}
	return rows.Err()
}

// exists makes sure that the case is one of the caller's company.
func (h *Handler) exists(c *web.Ctx, cid string) error {
	if !caseID.MatchString(cid) {
		return web.Refuse(400, "INVALID_CASE", "The case ID is not valid.")
	}
	var x int
	err := h.read(c, cid, func(tx pgx.Tx) error {
		return one(c, tx, c.SQL("SELECT 1 FROM {awsca_cases} WHERE case_id = $1"), cid).Scan(&x)
	})
	// Without the tables there is no case of that id either.
	if errors.Is(err, pgx.ErrNoRows) || store.MissingTable(err) {
		return errNoCase
	}
	return err
}

// Reads is a handler for one case that only reads. Whether the case exists is
// asked next to the work, so nobody waits for two questions in a row.
func (h *Handler) Reads(f func(c *web.Ctx, cid string) (any, error)) func(*web.Ctx) (any, error) {
	return func(c *web.Ctx) (any, error) {
		cid := c.R.PathValue("case")
		if !caseID.MatchString(cid) {
			return nil, h.exists(c, cid)
		}
		var out any
		var there error
		err := web.Together(func() (err error) { out, err = f(c, cid); return }, func() error { there = h.exists(c, cid); return nil })
		switch {
		case there != nil:
			return nil, there
		case store.MissingTable(err):
			slog.Error("assessment: a table or column is missing", "schema", c.Tenant.Schema.String(), "err", err)
			return nil, web.Refuse(503, "ASSESSMENT_NOT_PROVISIONED", "Threat investigation is still being set up for your company. Please try again later.")
		}
		return out, err
	}
}

// Changes is a handler for one case that changes something: first the case,
// then the work.
func (h *Handler) Changes(f func(c *web.Ctx, cid string) (any, error)) func(*web.Ctx) (any, error) {
	return func(c *web.Ctx) (any, error) {
		cid := c.R.PathValue("case")
		if err := h.exists(c, cid); err != nil {
			return nil, err
		}
		return f(c, cid)
	}
}

// did writes down who changed what. The service has already done it by then,
// so a failure here is logged and not told as if nothing had happened.
func (h *Handler) did(c *web.Ctx, action, cid, name string, details obj) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(c), 10*time.Second)
	defer cancel()
	if err := audit.Write(ctx, h.db.Pool, h.db.Registry, audit.By(c, "case."+action, "case", cid, name, details)); err != nil {
		slog.Error("assessment: audit", "action", action, "err", err)
	}
}

// caseName is how a case is called, for the audit log.
func (h *Handler) caseName(c *web.Ctx, cid string) string {
	var name string
	_ = h.read(c, cid, func(tx pgx.Tx) error {
		return one(c, tx, c.SQL("SELECT coalesce(name, '') FROM {awsca_cases} WHERE case_id = $1"), cid).Scan(&name)
	})
	return name
}

// ── small helpers ───────────────────────────────────────────────────────

func empty(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func text(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// list reads a column that holds a JSON list as text; anything else is an empty list.
func list(s *string) []any {
	var v []any
	if s != nil && json.Unmarshal([]byte(*s), &v) == nil && v != nil {
		return v
	}
	return []any{}
}

func object(s *string) obj {
	var v obj
	if s != nil && json.Unmarshal([]byte(*s), &v) == nil && v != nil {
		return v
	}
	return obj{}
}

func words(l []any) []string {
	out := []string{}
	for _, v := range l {
		if s, ok := v.(string); ok && s != "" {
			out = append(out, s)
		}
	}
	return out
}

func number(v any) float64 {
	switch x := v.(type) {
	case float64:
		return x
	case string:
		f, _ := strconv.ParseFloat(strings.TrimSpace(x), 64)
		return f
	}
	return 0
}

func like(s string) string {
	return "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s) + "%"
}

// page reads limit and offset; 0 means the whole list.
func page(c *web.Ctx, def, most int) (limit, offset int) {
	q := c.R.URL.Query()
	limit, _ = strconv.Atoi(q.Get("limit"))
	offset, _ = strconv.Atoi(q.Get("offset"))
	if limit <= 0 {
		limit = def
	}
	return min(limit, most), max(0, offset)
}

// tookTooLong: the database gave up on a query of ours because of its time limit.
func tookTooLong(err error) bool {
	var pe *pgconn.PgError
	return errors.As(err, &pe) && pe.Code == "57014"
}
