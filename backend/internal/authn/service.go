// Package authn signs people in: workspace, then password, then second step.
package authn

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"reflect"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/audit"
	"github.com/deepalgorithms/nhi/internal/authz"
	"github.com/deepalgorithms/nhi/internal/config"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// CookieName holds the refresh token. It is never in a response body.
const CookieName = "nhi_refresh"

const (
	maxFailed = 5
	lockFor   = 15 * time.Minute
)

// MinPassword is how long a password has to be.
const MinPassword = 12

// Lock says after how many wrong passwords an account is locked, and how long.
func Lock() (int, time.Duration) { return maxFailed, lockFor }

var slugRe = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`)

// Service holds what signing in needs.
type Service struct {
	cfg   *config.Config
	db    *store.DB
	seal  *Sealer
	byIP  *limiter
	byWho *limiter
	fails *limiter // wrong tries for accounts that may not exist

	mu    sync.Mutex
	cache map[string]cached

	oidc oidcCache
}

type cached struct {
	at     time.Time
	user   web.User
	tenant *store.Tenant
}

// New makes the service.
func New(cfg *config.Config, db *store.DB) (*Service, error) {
	s, err := NewSealer(cfg.SealKey)
	if err != nil {
		return nil, err
	}
	return &Service{cfg: cfg, db: db, seal: s, byIP: newLimiter(60, time.Minute), byWho: newLimiter(20, time.Minute),
		fails: newLimiter(maxFailed, lockFor), cache: map[string]cached{}}, nil
}

// Open reads a sealed or plain value sent by the console.
func (s *Service) Open(v string) (string, error) {
	p, err := s.seal.Open(v)
	if err != nil {
		return "", web.Refuse(400, "PASSWORD_NOT_ENCRYPTED", "The password could not be read. Reload the page and try again.")
	}
	return p, nil
}

type account struct {
	id, tenantID, email, name, hash, method, role string
	active, mfa, mustChange                       bool
	mfaSecret, mfaPending                         string
	recovery                                      []string
	lastStep                                      int64
	lockedUntil                                   *time.Time
	created                                       time.Time
}

const accountCols = `id, tenant_id, email, full_name, coalesce(password_hash,''), auth_method, role, is_active, mfa_enabled,
	must_change_password, coalesce(mfa_secret,''), coalesce(mfa_pending_secret,''), mfa_recovery_hashes, mfa_last_step, locked_until, created_at`

func scanAccount(r pgx.Row) (*account, error) {
	var a account
	err := r.Scan(&a.id, &a.tenantID, &a.email, &a.name, &a.hash, &a.method, &a.role, &a.active, &a.mfa,
		&a.mustChange, &a.mfaSecret, &a.mfaPending, &a.recovery, &a.lastStep, &a.lockedUntil, &a.created)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return &a, err
}

func wrong() *web.Error {
	return web.Refuse(401, "AUTHENTICATION_FAILED", "The email or password is not right")
}

func tooMany(wait int) *web.Error {
	e := web.Refuse(429, "RATE_LIMITED", "Too many tries. Wait %s and try again.", inWords(wait))
	e.Wait = wait
	return e
}

func inWords(sec int) string {
	if sec > 90 {
		return fmt.Sprintf("%d minutes", (sec+59)/60)
	}
	return fmt.Sprintf("%d seconds", sec)
}

// LoginRequest is the body of POST /login.
type LoginRequest struct {
	Slug     string `json:"slug"`
	Email    string `json:"email"`
	Username string `json:"username"`
	Password string `json:"password"`
	MFACode  string `json:"mfa_code"`
}

// Session is a successful sign-in.
type Session struct {
	Token            string         `json:"token"`
	User             map[string]any `json:"user"`
	Workspace        map[string]any `json:"workspace"`
	ExpiresIn        int            `json:"expires_in"`
	RefreshExpiresIn int            `json:"refresh_expires_in"`
	refresh          string
}

// slugOf finds the workspace the request names: body, header, then subdomain.
func (s *Service) slugOf(r *http.Request, body string) string {
	pick := body
	if pick == "" {
		pick = r.Header.Get("X-Tenant-Slug")
	}
	if pick == "" && s.cfg.BaseDomain != "" {
		host := r.Host
		if h, _, err := net.SplitHostPort(host); err == nil {
			host = h
		}
		if sub, ok := strings.CutSuffix(strings.ToLower(host), "."+s.cfg.BaseDomain); ok && !strings.Contains(sub, ".") {
			pick = sub
		}
	}
	return strings.ToLower(strings.TrimSpace(pick))
}

// Login checks a sign-in and opens a session.
func (s *Service) Login(r *http.Request, in LoginRequest) (*Session, error) {
	ctx, ip := r.Context(), web.ClientIP(r)
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if email == "" {
		email = strings.ToLower(strings.TrimSpace(in.Username))
	}
	if email == "" || in.Password == "" {
		return nil, web.Bad("Enter your email and password")
	}
	if len(email) > 255 || len(in.Password) > 2000 {
		return nil, web.Bad("The email or password is too long")
	}
	if ip != nil {
		if wait := s.byIP.take(ip.String()); wait > 0 {
			return nil, tooMany(wait)
		}
	}
	if wait := s.byWho.take(email); wait > 0 {
		return nil, tooMany(wait)
	}
	password, err := s.Open(in.Password)
	if err != nil {
		return nil, err
	}
	slug := s.slugOf(r, in.Slug)
	if slug == "" {
		slug, err = s.findWorkspace(ctx, email, password, ip)
		if err != nil {
			return nil, err
		}
	} else if !slugRe.MatchString(slug) {
		slug = "-" // cannot exist; goes the same way as an unknown one
	}
	return s.loginTo(r, slug, email, password, in.MFACode)
}

// findWorkspace is for people who did not name their workspace. The password
// is checked first and only the workspaces it opens are named, so this cannot
// be used to find out who is a customer.
func (s *Service) findWorkspace(ctx context.Context, email, password string, ip *netip.Addr) (string, error) {
	rows, err := s.db.Pool.Query(ctx, s.db.Registry.SQL(`SELECT t.slug, t.name, coalesce(u.password_hash,''), u.auth_method,
			coalesce(u.locked_until > now(), false)
		FROM {dashboard_user} u JOIN {tenant} t USING (tenant_id)
		WHERE lower(u.email) = $1 AND t.status = 'active' AND u.is_active ORDER BY t.name LIMIT 20`), email)
	if err != nil {
		return "", err
	}
	type ws struct {
		Slug string `json:"slug"`
		Name string `json:"name"`
	}
	var all, open []ws
	var sso []ws
	checked := false
	for rows.Next() {
		var w ws
		var hash, method string
		var locked bool
		if err := rows.Scan(&w.Slug, &w.Name, &hash, &method, &locked); err != nil {
			rows.Close()
			return "", err
		}
		all = append(all, w)
		if method != "local_password" {
			sso = append(sso, w)
			continue
		}
		checked = true
		if VerifyPassword(hash, password) && !locked {
			open = append(open, w)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return "", err
	}
	if !checked {
		VerifyPassword(dummyHash, password)
	}
	switch {
	case len(open) == 1:
		return open[0].Slug, nil
	case len(open) > 1:
		e := web.Refuse(409, "WORKSPACE_REQUIRED", "Choose the workspace to open")
		e.Data = map[string]any{"workspaces": open}
		return "", e
	case len(all) == 1 && len(sso) == 0:
		return all[0].Slug, nil // counts the wrong try on the account itself
	}
	return "", s.unknown(ctx, "", email, ip)
}

// unknown answers for an account that is not there exactly as for a wrong
// password, down to the wait after five tries.
func (s *Service) unknown(ctx context.Context, slug, email string, ip *netip.Addr) error {
	if wait := s.fails.take(slug + "\x1f" + email); wait > 0 {
		return tooMany(wait)
	}
	if err := audit.Write(ctx, s.db.Pool, s.db.Registry, audit.Entry{ActorEmail: email, Action: "auth.login", Outcome: "failure", IP: ip,
		Details: map[string]any{"why": "unknown"}}); err != nil {
		return err
	}
	return wrong()
}

func (s *Service) loginTo(r *http.Request, slug, email, password, code string) (*Session, error) {
	ctx, ip := r.Context(), web.ClientIP(r)
	t, err := s.db.TenantBySlug(ctx, slug)
	if err != nil {
		return nil, err
	}
	if t == nil {
		VerifyPassword(dummyHash, password)
		return nil, s.unknown(ctx, slug, email, ip)
	}
	var out *Session
	var refusal error // committed together with the failed-try counter
	err = s.db.Tx(ctx, func(tx pgx.Tx) error {
		a, err := scanAccount(tx.QueryRow(ctx, s.db.Registry.SQL("SELECT "+accountCols+
			" FROM {dashboard_user} WHERE tenant_id = $1 AND lower(email) = $2 FOR UPDATE"), t.ID, email))
		if err != nil {
			return err
		}
		if a == nil {
			VerifyPassword(dummyHash, password)
			refusal = s.unknown(ctx, slug, email, ip)
			return nil
		}
		entry := audit.Entry{TenantID: t.ID, ActorID: a.id, ActorEmail: a.email, Action: "auth.login", IP: ip}
		fail := func(why string, e error) error {
			refusal = e
			entry.Outcome, entry.Details = "failure", map[string]any{"why": why}
			return audit.Write(ctx, tx, s.db.Registry, entry)
		}
		count := func(why string) error {
			var locked *time.Time
			if err := tx.QueryRow(ctx, s.db.Registry.SQL(`UPDATE {dashboard_user} SET
				failed_login_count = CASE WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1 ELSE failed_login_count + 1 END,
				locked_until = CASE WHEN locked_until IS NOT NULL AND locked_until <= now() THEN NULL
					WHEN failed_login_count + 1 >= $2 THEN now() + $3::interval ELSE locked_until END,
				updated_at = now() WHERE id = $1 RETURNING locked_until`), a.id, maxFailed, lockFor).Scan(&locked); err != nil {
				return err
			}
			if why == "mfa" {
				return fail(why, web.Refuse(401, "MFA_INVALID", "This code is not right. Use the newest one from your app."))
			}
			return fail(why, wrong())
		}
		if a.lockedUntil != nil && a.lockedUntil.After(time.Now()) {
			return fail("locked", tooMany(int(time.Until(*a.lockedUntil).Seconds())+1))
		}
		if a.method != "local_password" {
			VerifyPassword(dummyHash, password)
			if a.method == "sso_oidc" && t.Settings.SSO != nil && t.Status == "active" {
				e := web.Refuse(409, "SSO_REQUIRED", "This workspace signs in with %s", t.Settings.SSO.Name)
				e.Data = map[string]any{"redirect_url": "/api/v1/auth/sso/" + url.PathEscape(t.Slug)}
				return fail("sso", e)
			}
			return fail("sso", wrong())
		}
		if !VerifyPassword(a.hash, password) {
			return count("password")
		}
		// From here on the password was right, so the answer may say more.
		if t.Status != "active" {
			return fail("tenant "+t.Status, web.Refuse(403, "TENANT_SUSPENDED", "This workspace is not active. Contact your administrator."))
		}
		if !a.active {
			return fail("disabled", web.Refuse(403, "ACCOUNT_DISABLED", "Your account is switched off. Contact your administrator."))
		}
		method := "password"
		if a.mfa || t.Settings.MFARequired {
			ok, e, err := s.secondStep(ctx, tx, t, a, code)
			if err != nil {
				return err
			}
			if e != nil {
				refusal = e // asking for the code is not a failed try
				return nil
			}
			if !ok {
				return count("mfa")
			}
			method = "password+code"
		}
		out, err = s.open(ctx, tx, r, t, a, method)
		return err
	})
	if err != nil {
		return nil, err
	}
	if refusal != nil {
		return nil, refusal
	}
	s.byWho.forget(email)
	return out, nil
}

// secondStep checks the one-time code. It returns ok, or what the console has
// to ask for next.
func (s *Service) secondStep(ctx context.Context, tx pgx.Tx, t *store.Tenant, a *account, code string) (bool, *web.Error, error) {
	about := "mfa:" + a.id
	if a.mfa {
		if strings.TrimSpace(code) == "" {
			return false, web.Refuse(401, "MFA_REQUIRED", "Enter the code from your authenticator app"), nil
		}
		secret, err := decryptField(s.cfg.FieldKey, a.mfaSecret, about)
		if err != nil {
			return false, nil, err
		}
		if step, ok := checkTOTP(secret, code, time.Now(), a.lastStep); ok {
			_, err := tx.Exec(ctx, s.db.Registry.SQL("UPDATE {dashboard_user} SET mfa_last_step = $2 WHERE id = $1"), a.id, step)
			return true, nil, err
		}
		h := ids.Hash("recovery", a.id, strings.ToLower(strings.ReplaceAll(strings.TrimSpace(code), "-", "")))
		tag, err := tx.Exec(ctx, s.db.Registry.SQL(`UPDATE {dashboard_user} SET mfa_recovery_hashes = array_remove(mfa_recovery_hashes, $2)
			WHERE id = $1 AND $2 = ANY(mfa_recovery_hashes)`), a.id, h)
		return tag.RowsAffected() == 1, nil, err
	}
	// The workspace asks for a second step and this person has none yet.
	if code != "" && a.mfaPending != "" {
		secret, err := decryptField(s.cfg.FieldKey, a.mfaPending, about)
		if err != nil {
			return false, nil, err
		}
		step, ok := checkTOTP(secret, code, time.Now(), 0)
		if !ok {
			return false, nil, nil
		}
		_, err = tx.Exec(ctx, s.db.Registry.SQL(`UPDATE {dashboard_user} SET mfa_enabled = true, mfa_secret = mfa_pending_secret,
			mfa_pending_secret = NULL, mfa_last_step = $2 WHERE id = $1`), a.id, step)
		return true, nil, err
	}
	secret := newTOTPSecret()
	enc, err := encryptField(s.cfg.FieldKey, secret, about)
	if err != nil {
		return false, nil, err
	}
	if _, err := tx.Exec(ctx, s.db.Registry.SQL("UPDATE {dashboard_user} SET mfa_pending_secret = $2 WHERE id = $1"), a.id, enc); err != nil {
		return false, nil, err
	}
	e := web.Refuse(401, "MFA_SETUP_REQUIRED", "This workspace asks for a second step. Add it to your authenticator app.")
	e.Data = map[string]any{"secret": secret, "otpauth_url": totpURL(secret, a.email, t.Slug)}
	return false, e, nil
}

// open starts a session. The audit line is written in the same transaction:
// without it no token leaves the server.
func (s *Service) open(ctx context.Context, tx pgx.Tx, r *http.Request, t *store.Tenant, a *account, method string) (*Session, error) {
	ip := web.ClientIP(r)
	if _, err := tx.Exec(ctx, s.db.Registry.SQL(`UPDATE {dashboard_user} SET failed_login_count = 0, locked_until = NULL,
		last_login_at = now(), last_login_ip = $2, updated_at = now() WHERE id = $1`), a.id, ip); err != nil {
		return nil, err
	}
	sid := ids.New("ses")
	ua := r.UserAgent()
	if len(ua) > 400 {
		ua = ua[:400]
	}
	if _, err := tx.Exec(ctx, s.db.Registry.SQL(`INSERT INTO {user_session} (id, tenant_id, user_id, ip, user_agent, expires_at)
		VALUES ($1,$2,$3,$4,$5, now() + $6::interval)`), sid, t.ID, a.id, ip, strings.ToValidUTF8(ua, ""), s.cfg.SessionMax); err != nil {
		return nil, err
	}
	if err := audit.Write(ctx, tx, s.db.Registry, audit.Entry{TenantID: t.ID, ActorID: a.id, ActorEmail: a.email, Action: "auth.login",
		IP: ip, Details: map[string]any{"method": method}}); err != nil {
		return nil, err
	}
	return s.issue(ctx, tx, t, a, sid)
}

// claims carries the names both documents use for the same thing.
type claims struct {
	jwt.RegisteredClaims
	TID      string `json:"tid"`
	Slug     string `json:"slug"`
	DB       string `json:"db"`
	Role     string `json:"role"`
	SID      string `json:"sid"`
	UserID   string `json:"user_id"`
	TenantID string `json:"tenant_id"`
	DBName   string `json:"db_name"`
}

func (s *Service) issue(ctx context.Context, q store.Querier, t *store.Tenant, a *account, sid string) (*Session, error) {
	refresh := ids.Secret(32)
	var refreshSeconds int
	// a refresh token never outlives its session
	if err := q.QueryRow(ctx, s.db.Registry.SQL(`INSERT INTO {refresh_token} (token_hash, session_id, expires_at)
		SELECT $1, id, least(now() + $3::interval, expires_at) FROM {user_session} WHERE id = $2
		RETURNING extract(epoch FROM expires_at - now())::int`), ids.Hash(refresh), sid, s.cfg.RefreshTTL).Scan(&refreshSeconds); err != nil {
		return nil, err
	}
	now := time.Now()
	role := authz.Normalize(a.role)
	tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims{
		RegisteredClaims: jwt.RegisteredClaims{Subject: a.id, Issuer: "nhi", Audience: jwt.ClaimStrings{"nhi-console"},
			IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(now.Add(s.cfg.AccessTTL))},
		TID: t.ID, Slug: t.Slug, DB: t.Schema.String(), Role: string(role), SID: sid,
		UserID: a.id, TenantID: t.ID, DBName: t.Schema.String(),
	}).SignedString(s.cfg.JWTSecret)
	if err != nil {
		return nil, err
	}
	return &Session{Token: tok, refresh: refresh, ExpiresIn: int(s.cfg.AccessTTL.Seconds()), RefreshExpiresIn: refreshSeconds,
		User: map[string]any{"id": a.id, "email": a.email, "full_name": a.name, "role": role, "tenant_id": t.ID, "status": "active",
			"last_login_at": now.UTC().Format(time.RFC3339), "created_at": a.created.UTC().Format(time.RFC3339),
			"capabilities": authz.Capabilities(role), "mfa_enabled": a.mfa || t.Settings.MFARequired, "must_change_password": a.mustChange},
		Workspace: map[string]any{"slug": t.Slug, "name": t.Name, "features": t.Settings.Features}}, nil
}

const refreshGrace = 10 * time.Second

// Refresh swaps a refresh token for a new pair. A token that was already used
// means somebody has a copy: every session of that person ends.
func (s *Service) Refresh(r *http.Request, token string) (*Session, error) {
	ctx := r.Context()
	invalid := web.Refuse(401, "REFRESH_INVALID", "Your session has ended. Sign in again.")
	if token == "" {
		return nil, invalid
	}
	var out *Session
	var refusal error
	err := s.db.Tx(ctx, func(tx pgx.Tx) error {
		var sid, uid, tid string
		var used *time.Time
		var example *string
		var expired, revoked bool
		err := tx.QueryRow(ctx, s.db.Registry.SQL(`SELECT f.session_id, s.user_id, s.tenant_id, s.example_id, f.used_at,
				f.expires_at <= now() OR s.expires_at <= now(), s.revoked_at IS NOT NULL
			FROM {refresh_token} f JOIN {user_session} s ON s.id = f.session_id WHERE f.token_hash = $1 FOR UPDATE OF f`),
			ids.Hash(token)).Scan(&sid, &uid, &tid, &example, &used, &expired, &revoked)
		if errors.Is(err, pgx.ErrNoRows) {
			refusal = invalid
			return nil
		}
		if err != nil {
			return err
		}
		if revoked || (expired && used == nil) {
			refusal = invalid
			return nil
		}
		// two tabs may refresh in the same moment: that is not a copy
		if used != nil && time.Since(*used) > refreshGrace {
			refusal = web.Refuse(401, "REFRESH_REUSED", "This session was used in two places and has been closed. Sign in again.")
			if err := s.endAll(ctx, tx, uid, "refresh_reused", ""); err != nil {
				return err
			}
			return audit.Write(ctx, tx, s.db.Registry, audit.Entry{TenantID: tid, ActorID: uid, Action: "auth.refresh_reused",
				Outcome: "failure", IP: web.ClientIP(r)})
		}
		a, err := scanAccount(tx.QueryRow(ctx, s.db.Registry.SQL("SELECT "+accountCols+" FROM {dashboard_user} WHERE id = $1"), uid))
		if err != nil {
			return err
		}
		t, err := s.db.TenantByID(ctx, tid)
		if err != nil {
			return err
		}
		if a == nil || t == nil || t.Status != "active" {
			refusal = invalid
			return nil
		}
		if !a.active {
			refusal = web.Refuse(403, "ACCOUNT_DISABLED", "Your account is switched off. Contact your administrator.")
			return nil
		}
		if _, err := tx.Exec(ctx, s.db.Registry.SQL("UPDATE {refresh_token} SET used_at = coalesce(used_at, now()) WHERE token_hash = $1"), ids.Hash(token)); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, s.db.Registry.SQL("UPDATE {user_session} SET last_seen_at = now() WHERE id = $1"), sid); err != nil {
			return err
		}
		if t, err = s.shown(ctx, t, example); err != nil {
			return err
		}
		out, err = s.issue(ctx, tx, t, a, sid)
		return err
	})
	if err != nil {
		return nil, err
	}
	if refusal != nil {
		return nil, refusal
	}
	return out, nil
}

// Logout ends the session of a refresh token. Doing it twice is fine.
func (s *Service) Logout(ctx context.Context, token string, ip *netip.Addr) error {
	if token == "" {
		return nil
	}
	var sid, uid, tid string
	err := s.db.Pool.QueryRow(ctx, s.db.Registry.SQL(`UPDATE {user_session} s SET revoked_at = now(), revoked_why = 'logout'
		FROM {refresh_token} f WHERE f.session_id = s.id AND f.token_hash = $1 AND s.revoked_at IS NULL
		RETURNING s.id, s.user_id, s.tenant_id`), ids.Hash(token)).Scan(&sid, &uid, &tid)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	s.drop(sid)
	return audit.Write(ctx, s.db.Pool, s.db.Registry, audit.Entry{TenantID: tid, ActorID: uid, Action: "auth.logout", IP: ip})
}

// endAll closes every session of a user, except one if named.
func (s *Service) endAll(ctx context.Context, q store.Querier, userID, why, except string) error {
	_, err := q.Exec(ctx, s.db.Registry.SQL(`UPDATE {user_session} SET revoked_at = now(), revoked_why = $2
		WHERE user_id = $1 AND revoked_at IS NULL AND id <> $3`), userID, why, except)
	s.mu.Lock()
	for k, v := range s.cache {
		if v.user.ID == userID && k != except {
			delete(s.cache, k)
		}
	}
	s.mu.Unlock()
	return err
}

// EndAll is endAll for user management.
func (s *Service) EndAll(ctx context.Context, q store.Querier, userID, why string) error {
	return s.endAll(ctx, q, userID, why, "")
}

// Forget reads a workspace again with the next request, after it was changed.
func (s *Service) Forget(tenantID string) {
	s.mu.Lock()
	for k, v := range s.cache {
		if v.tenant.ID == tenantID {
			delete(s.cache, k)
		}
	}
	s.mu.Unlock()
}

func (s *Service) drop(sid string) {
	s.mu.Lock()
	delete(s.cache, sid)
	s.mu.Unlock()
}

// Sure answers, once, whether what Identify said still holds. If not, it says
// who and where the caller is now, or why there is no answer for them.
type Sure func() (u *web.User, t *store.Tenant, same bool, err error)

const (
	fresh = 10 * time.Second // the longest a change to an account may take to count
	known = 30 * time.Minute // a session seen this long ago is worth starting with
)

// Identify turns the bearer token of a request into its user and tenant. The
// token only names the session: whether it still counts, the role and the
// schema are read from the registry, at most ten seconds old. Suspending a
// tenant or a person therefore works at once and not when the token runs out.
//
// With early, somebody known from before is named at once and the registry is
// asked meanwhile. The caller must then hear sure before it answers anything.
func (s *Service) Identify(r *http.Request, early bool) (*web.User, *store.Tenant, Sure, error) {
	no := web.Refuse(401, "UNAUTHORIZED", "Sign in to continue")
	raw, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok {
		return nil, nil, nil, no
	}
	var c claims
	if _, err := jwt.ParseWithClaims(raw, &c, func(*jwt.Token) (any, error) { return s.cfg.JWTSecret, nil },
		jwt.WithValidMethods([]string{"HS256"}), jwt.WithIssuer("nhi"), jwt.WithAudience("nhi-console"), jwt.WithExpirationRequired()); err != nil {
		return nil, nil, nil, no
	}
	read := func() (*cached, error) {
		u, t, err := s.load(r.Context(), c.SID)
		if err != nil {
			return nil, err
		}
		if u == nil {
			s.drop(c.SID)
			return nil, no
		}
		hit := cached{time.Now(), *u, t}
		s.mu.Lock()
		if len(s.cache) > 20_000 {
			s.cache = map[string]cached{}
		}
		s.cache[c.SID] = hit
		s.mu.Unlock()
		if u.ID != c.Subject || t.ID != c.TID {
			return nil, no
		}
		return &hit, nil
	}
	s.mu.Lock()
	hit, ok := s.cache[c.SID]
	s.mu.Unlock()
	age := time.Since(hit.at)
	if !ok || age > fresh && !early || age > known || hit.user.ID != c.Subject || hit.tenant.ID != c.TID {
		now, err := read()
		if err != nil {
			return nil, nil, nil, err
		}
		return &now.user, now.tenant, nil, nil
	}
	if age <= fresh {
		return &hit.user, hit.tenant, nil, nil
	}
	type found struct {
		hit *cached
		err error
	}
	asked := make(chan found, 1)
	go func() {
		defer func() {
			if p := recover(); p != nil {
				slog.Error("reading a session", "panic", p)
				asked <- found{err: errors.New("the session could not be read")}
			}
		}()
		now, err := read()
		asked <- found{now, err}
	}()
	return &hit.user, hit.tenant, func() (*web.User, *store.Tenant, bool, error) {
		f := <-asked
		if f.err != nil {
			return nil, nil, false, f.err
		}
		return &f.hit.user, f.hit.tenant, f.hit.user == hit.user && reflect.DeepEqual(f.hit.tenant, hit.tenant), nil
	}, nil
}

func (s *Service) load(ctx context.Context, sid string) (*web.User, *store.Tenant, error) {
	var u web.User
	var role, tid string
	var example *string
	err := s.db.Pool.QueryRow(ctx, s.db.Registry.SQL(`SELECT u.id, u.email, u.full_name, u.role, u.tenant_id, s.example_id
		FROM {user_session} s JOIN {dashboard_user} u ON u.id = s.user_id
		WHERE s.id = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND u.is_active`), sid).Scan(&u.ID, &u.Email, &u.Name, &role, &tid, &example)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil, nil
	}
	if err != nil {
		return nil, nil, err
	}
	t, err := s.db.TenantByID(ctx, tid)
	if err != nil || t == nil || t.Status != "active" {
		return nil, nil, err
	}
	u.Role, u.SessionID, u.Home = authz.Normalize(role), sid, t.ID
	t, err = s.shown(ctx, t, example)
	return &u, t, err
}

// shown is the workspace a session looks at: its own, or the example company
// that was made for it. Anything else in the registry counts as its own.
func (s *Service) shown(ctx context.Context, home *store.Tenant, example *string) (*store.Tenant, error) {
	if example == nil {
		return home, nil
	}
	e, err := s.db.TenantByID(ctx, *example)
	if err != nil {
		return nil, err
	}
	if e == nil || e.Status != "active" || e.Settings.Example == nil || e.Settings.Example.Of != home.ID || e.Settings.Example.State != "ready" {
		return home, nil
	}
	return e, nil
}

// Look turns a session to an example company, or back with an empty id. The
// token of the session names the workspace, so the next request renews it.
func (s *Service) Look(c *web.Ctx, example string) error {
	_, err := s.db.Pool.Exec(c, s.db.Registry.SQL("UPDATE {user_session} SET example_id = nullif($2,'') WHERE id = $1"), c.User.SessionID, example)
	s.drop(c.User.SessionID)
	return err
}
