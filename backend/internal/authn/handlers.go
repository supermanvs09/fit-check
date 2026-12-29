package authn

import (
	"encoding/json"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/audit"
	"github.com/deepalgorithms/nhi/internal/authz"
	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/web"
)

func (s *Service) setCookie(w http.ResponseWriter, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{Name: CookieName, Value: value, Path: "/api", MaxAge: maxAge,
		HttpOnly: true, Secure: !s.cfg.InsecureCookie, SameSite: http.SameSiteStrictMode})
}

func noQuery(r *http.Request) error { return web.NewParams(r).Err() }

// Public registers the endpoints that need no token.
func (s *Service) Public(mux *http.ServeMux) {
	login := func(w http.ResponseWriter, r *http.Request) {
		var in LoginRequest
		if err := noQuery(r); err != nil {
			web.Fail(w, r, err, "")
			return
		}
		if err := web.Body(w, r, &in); err != nil {
			web.Fail(w, r, err, "")
			return
		}
		out, err := s.Login(r, in)
		if err != nil {
			web.Fail(w, r, err, "LOGIN_FAILED")
			return
		}
		s.setCookie(w, out.refresh, out.RefreshExpiresIn)
		web.OK(w, "Login successful", out)
	}
	mux.HandleFunc("POST /api/v1/login", login)
	mux.HandleFunc("POST /api/v1/auth/login", login)

	mux.HandleFunc("GET /api/v1/auth/payload-key", func(w http.ResponseWriter, r *http.Request) {
		web.OK(w, "Payload key retrieved", map[string]string{"public_key": s.seal.PublicKey()})
	})

	refresh := func(w http.ResponseWriter, r *http.Request) {
		token, err := s.presented(w, r)
		if err == nil {
			var out *Session
			if out, err = s.Refresh(r, token); err == nil {
				s.setCookie(w, out.refresh, out.RefreshExpiresIn)
				web.OK(w, "Session refreshed", out)
				return
			}
			s.setCookie(w, "", -1)
		}
		web.Fail(w, r, err, "REFRESH_FAILED")
	}
	mux.HandleFunc("POST /api/v1/refresh", refresh)
	mux.HandleFunc("POST /api/v1/auth/refresh", refresh)

	logout := func(w http.ResponseWriter, r *http.Request) {
		token, err := s.presented(w, r)
		if err == nil {
			err = s.Logout(r.Context(), token, web.ClientIP(r))
		}
		if err != nil {
			web.Fail(w, r, err, "LOGOUT_FAILED")
			return
		}
		s.setCookie(w, "", -1)
		web.OK(w, "Logged out", nil)
	}
	mux.HandleFunc("POST /api/v1/logout", logout)
	mux.HandleFunc("POST /api/v1/auth/logout", logout)

	s.ssoRoutes(mux)
}

// presented is the refresh token of the cookie, or of the body for clients
// that are not browsers.
func (s *Service) presented(w http.ResponseWriter, r *http.Request) (string, error) {
	if err := noQuery(r); err != nil {
		return "", err
	}
	if c, err := r.Cookie(CookieName); err == nil && c.Value != "" {
		return c.Value, nil
	}
	if r.ContentLength == 0 {
		return "", nil
	}
	var in struct {
		RefreshToken string `json:"refresh_token"`
	}
	err := web.Body(w, r, &in)
	return in.RefreshToken, err
}

// Me is the signed-in person.
func (s *Service) Me(c *web.Ctx) (any, error) {
	if err := c.Params().Err(); err != nil {
		return nil, err
	}
	return me(c, s.cfg.IdleMinutes)
}

// ── own account ─────────────────────────────────────────────────────────

func (s *Service) own(c *web.Ctx) (*account, error) {
	return scanAccount(s.db.Pool.QueryRow(c, s.db.Registry.SQL("SELECT "+accountCols+" FROM {dashboard_user} WHERE id = $1"), c.User.ID))
}

func (s *Service) confirmPassword(c *web.Ctx, a *account, sealed string) error {
	if wait := s.byWho.take("own:" + a.id); wait > 0 {
		return tooMany(wait)
	}
	pw, err := s.Open(sealed)
	if err != nil {
		return err
	}
	if a.method != "local_password" {
		return web.Bad("Your password is managed by your company's sign-in provider")
	}
	if !VerifyPassword(a.hash, pw) {
		return web.Refuse(403, "PASSWORD_WRONG", "Your current password is not right")
	}
	return nil
}

// ChangePassword sets a new password and signs out every other browser.
func (s *Service) ChangePassword(c *web.Ctx) (any, error) {
	var in struct {
		Current string `json:"current_password"`
		New     string `json:"new_password"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	a, err := s.own(c)
	if err != nil {
		return nil, err
	}
	if err := s.confirmPassword(c, a, in.Current); err != nil {
		return nil, err
	}
	pw, err := s.Open(in.New)
	if err != nil {
		return nil, err
	}
	if err := CheckNewPassword(pw, a.email); err != nil {
		return nil, web.Bad("%s", err.Error())
	}
	if VerifyPassword(a.hash, pw) {
		return nil, web.Bad("Choose a password you do not use now")
	}
	err = s.db.Tx(c, func(tx pgx.Tx) error {
		if _, err := tx.Exec(c, s.db.Registry.SQL(`UPDATE {dashboard_user} SET password_hash = $2, password_changed_at = now(),
			must_change_password = false, updated_at = now() WHERE id = $1`), a.id, HashPassword(pw)); err != nil {
			return err
		}
		if err := s.endAll(c, tx, a.id, "password_changed", c.User.SessionID); err != nil {
			return err
		}
		return audit.Write(c, tx, s.db.Registry, audit.By(c, "account.password_changed", "user", a.id, a.email, nil))
	})
	return nil, err
}

// StartMFA makes a new secret to add to an authenticator app.
func (s *Service) StartMFA(c *web.Ctx) (any, error) {
	var in struct {
		Password string `json:"password"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	a, err := s.own(c)
	if err != nil {
		return nil, err
	}
	if a.mfa {
		return nil, web.Refuse(409, "MFA_ALREADY_ON", "The second step is already on")
	}
	if err := s.confirmPassword(c, a, in.Password); err != nil {
		return nil, err
	}
	secret := newTOTPSecret()
	enc, err := encryptField(s.cfg.FieldKey, secret, "mfa:"+a.id)
	if err != nil {
		return nil, err
	}
	if _, err := s.db.Pool.Exec(c, s.db.Registry.SQL("UPDATE {dashboard_user} SET mfa_pending_secret = $2 WHERE id = $1"), a.id, enc); err != nil {
		return nil, err
	}
	return map[string]string{"secret": secret, "otpauth_url": totpURL(secret, a.email, c.Tenant.Slug)}, nil
}

// ConfirmMFA switches the second step on once the first code is right, and
// returns the recovery codes, this one time.
func (s *Service) ConfirmMFA(c *web.Ctx) (any, error) {
	var in struct {
		Code string `json:"code"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	a, err := s.own(c)
	if err != nil {
		return nil, err
	}
	if a.mfaPending == "" {
		return nil, web.Bad("Start the set-up first")
	}
	if wait := s.byWho.take("own:" + a.id); wait > 0 {
		return nil, tooMany(wait)
	}
	secret, err := decryptField(s.cfg.FieldKey, a.mfaPending, "mfa:"+a.id)
	if err != nil {
		return nil, err
	}
	step, ok := checkTOTP(secret, in.Code, time.Now(), 0)
	if !ok {
		return nil, web.Refuse(400, "MFA_INVALID", "This code is not right. Use the newest one from your app.")
	}
	var codes, hashes []string
	for range 8 {
		raw := ids.Secret(5)[:8]
		codes = append(codes, raw[:4]+"-"+raw[4:])
		hashes = append(hashes, ids.Hash("recovery", a.id, raw))
	}
	err = s.db.Tx(c, func(tx pgx.Tx) error {
		if _, err := tx.Exec(c, s.db.Registry.SQL(`UPDATE {dashboard_user} SET mfa_enabled = true, mfa_secret = mfa_pending_secret,
			mfa_pending_secret = NULL, mfa_last_step = $2, mfa_recovery_hashes = $3, updated_at = now() WHERE id = $1`), a.id, step, hashes); err != nil {
			return err
		}
		return audit.Write(c, tx, s.db.Registry, audit.By(c, "account.mfa_on", "user", a.id, a.email, nil))
	})
	return map[string]any{"recovery_codes": codes}, err
}

// StopMFA switches the second step off, unless the workspace asks for it.
func (s *Service) StopMFA(c *web.Ctx) (any, error) {
	var in struct {
		Password string `json:"password"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	if c.Tenant.Settings.MFARequired {
		return nil, web.Refuse(409, "MFA_REQUIRED_BY_WORKSPACE", "Your workspace asks everyone for a second step")
	}
	a, err := s.own(c)
	if err != nil {
		return nil, err
	}
	if err := s.confirmPassword(c, a, in.Password); err != nil {
		return nil, err
	}
	err = s.db.Tx(c, func(tx pgx.Tx) error {
		if _, err := tx.Exec(c, s.db.Registry.SQL(`UPDATE {dashboard_user} SET mfa_enabled = false, mfa_secret = NULL, mfa_pending_secret = NULL,
			mfa_recovery_hashes = '{}', updated_at = now() WHERE id = $1`), a.id); err != nil {
			return err
		}
		return audit.Write(c, tx, s.db.Registry, audit.By(c, "account.mfa_off", "user", a.id, a.email, nil))
	})
	return nil, err
}

// Sessions lists where the person is signed in.
func (s *Service) Sessions(c *web.Ctx) (any, error) {
	if err := c.Params().Err(); err != nil {
		return nil, err
	}
	return registryList(c, `SELECT id, host(ip) AS ip, user_agent, created_at, last_seen_at, id = $2 AS is_current
		FROM {user_session} WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now() ORDER BY last_seen_at DESC`, c.User.ID, c.User.SessionID)
}

// EndSession signs out one browser, or all others with id "others".
func (s *Service) EndSession(c *web.Ctx) (any, error) {
	id := c.R.PathValue("id")
	if id == "others" {
		if err := s.endAll(c, s.db.Pool, c.User.ID, "signed_out", c.User.SessionID); err != nil {
			return nil, err
		}
	} else {
		tag, err := s.db.Pool.Exec(c, s.db.Registry.SQL(`UPDATE {user_session} SET revoked_at = now(), revoked_why = 'signed_out'
			WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`), id, c.User.ID)
		if err != nil {
			return nil, err
		}
		if tag.RowsAffected() == 0 {
			return nil, web.Missing("SESSION_NOT_FOUND", "This session has already ended")
		}
		s.drop(id)
	}
	return nil, audit.Write(c, s.db.Pool, s.db.Registry, audit.By(c, "account.session_ended", "session", id, "", nil))
}

// ── people (admins) ─────────────────────────────────────────────────────

// Users lists who can sign in to this workspace, one page at a time.
func (s *Service) Users(c *web.Ctx) (any, error) {
	p := c.Params()
	pg, q, role, state := p.Page(), p.Text("search"), p.CSVOf("role", "admin", "operator", "analyst", "viewer"), p.Enum("state", "", "active", "off", "locked")
	if err := p.Err(); err != nil {
		return nil, err
	}
	if role == nil {
		role = []string{}
	}
	const from = ` FROM {dashboard_user} u WHERE u.tenant_id = $1 AND ($2 = '' OR strpos(lower(u.full_name), lower($2)) > 0 OR strpos(lower(u.email), lower($2)) > 0) AND (cardinality($3::text[]) = 0 OR u.role = ANY($3))
		AND CASE $4 WHEN 'active' THEN u.is_active WHEN 'off' THEN NOT u.is_active WHEN 'locked' THEN u.locked_until > now() ELSE true END`
	var n int
	var rows, counts json.RawMessage
	err := web.Together(func() error {
		return s.db.Pool.QueryRow(c, s.db.Registry.SQL("SELECT count(*)"+from), c.Tenant.ID, q, role, state).Scan(&n)
	}, func() (err error) {
		rows, err = registryList(c, `SELECT u.id, u.email, u.full_name, u.role, u.auth_method, u.is_active, u.mfa_enabled, u.created_at, u.created_by,
			u.last_login_at, host(u.last_login_ip) AS last_login_ip, u.locked_until > now() AS is_locked,
			(SELECT count(*) FROM {user_session} s WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > now()) AS sessions`+from+` ORDER BY u.is_active DESC, lower(u.full_name), lower(u.email) LIMIT $5 OFFSET $6`, c.Tenant.ID, q, role, state, pg.Size, pg.Offset())
		return
	}, func() (err error) {
		counts, err = registryOne(c, `SELECT count(*) AS total, count(*) FILTER (WHERE is_active) AS active, count(*) FILTER (WHERE is_active AND (mfa_enabled OR auth_method <> 'local_password')) AS second_step, count(*) FILTER (WHERE is_active AND role = 'admin') AS admins,
		count(*) FILTER (WHERE is_active AND (last_login_at IS NULL OR last_login_at < now() - interval '30 days')) AS quiet,
		(SELECT coalesce(json_object_agg(x.role, x.n), '{}') FROM (SELECT role, count(*) AS n FROM {dashboard_user} WHERE tenant_id = $1 AND is_active GROUP BY 1) x) AS roles FROM {dashboard_user} WHERE tenant_id = $1`, c.Tenant.ID)
		return
	})
	return map[string]any{"data": rows, "counts": counts, "pagination": pg.Info(n, false)}, err
}

type userInput struct {
	Email      *string `json:"email"`
	FullName   *string `json:"full_name"`
	Role       *string `json:"role"`
	IsActive   *bool   `json:"is_active"`
	Password   *string `json:"password"`
	AuthMethod *string `json:"auth_method"`
	ResetMFA   bool    `json:"reset_mfa"`
	Unlock     bool    `json:"unlock"`
}

// AddUser creates an account with a first password the person must change.
func (s *Service) AddUser(c *web.Ctx) (any, error) {
	var in userInput
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	if c.InExample() {
		return nil, web.InExample()
	}
	if in.Email == nil || in.Role == nil {
		return nil, web.Bad("Enter an email and choose a role")
	}
	addr, err := mail.ParseAddress(strings.TrimSpace(*in.Email))
	if err != nil || addr.Name != "" || len(addr.Address) > 255 {
		return nil, web.Bad("This is not an email address")
	}
	if !authz.Known(*in.Role) {
		return nil, web.Bad("Unknown role %q", *in.Role)
	}
	email, name, method := strings.ToLower(addr.Address), "", "local_password"
	if in.FullName != nil {
		name = strings.TrimSpace(*in.FullName)
	}
	if in.AuthMethod != nil {
		method = *in.AuthMethod
	}
	var hash *string
	switch method {
	case "local_password":
		if in.Password == nil {
			return nil, web.Bad("Set a first password")
		}
		pw, err := s.Open(*in.Password)
		if err != nil {
			return nil, err
		}
		if err := CheckNewPassword(pw, email); err != nil {
			return nil, web.Bad("%s", err.Error())
		}
		h := HashPassword(pw)
		hash = &h
	case "sso_oidc":
		if c.Tenant.Settings.SSO == nil {
			return nil, web.Bad("Single sign-on is not set up for this workspace")
		}
	default:
		return nil, web.Bad("Unknown way to sign in")
	}
	id := ids.New("usr")
	err = s.db.Tx(c, func(tx pgx.Tx) error {
		if _, err := tx.Exec(c, s.db.Registry.SQL(`INSERT INTO {dashboard_user} (id, tenant_id, email, full_name, password_hash, auth_method, role, created_by, must_change_password)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`), id, c.Tenant.ID, email, name, hash, method, *in.Role, c.User.Email, hash != nil); err != nil {
			return err
		}
		return audit.Write(c, tx, s.db.Registry, audit.By(c, "user.added", "user", id, email, map[string]any{"role": *in.Role}))
	})
	if isUnique(err) {
		return nil, web.Refuse(409, "USER_EXISTS", "%s already has an account in this workspace", email)
	}
	return map[string]string{"id": id}, err
}

// ChangeUser changes a role, a name, a password or whether the account works.
func (s *Service) ChangeUser(c *web.Ctx) (any, error) {
	var in userInput
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	if in.Email != nil || in.AuthMethod != nil {
		return nil, web.Bad("The email and the way to sign in cannot be changed")
	}
	id := c.R.PathValue("id")
	err := s.db.Tx(c, func(tx pgx.Tx) error {
		a, err := scanAccount(tx.QueryRow(c, s.db.Registry.SQL("SELECT "+accountCols+" FROM {dashboard_user} WHERE id = $1 AND tenant_id = $2 FOR UPDATE"), id, c.Tenant.ID))
		if err != nil {
			return err
		}
		if a == nil {
			return web.Missing("USER_NOT_FOUND", "This person is not in your workspace")
		}
		loses := (in.Role != nil && authz.Normalize(*in.Role) != authz.Admin || in.IsActive != nil && !*in.IsActive) && authz.Normalize(a.role) == authz.Admin && a.active
		if loses {
			// a workspace always keeps an administrator; lock them all so two
			// admins cannot remove each other at the same moment
			var others int
			if err := tx.QueryRow(c, s.db.Registry.SQL(`SELECT count(*) FROM (SELECT id FROM {dashboard_user}
				WHERE tenant_id = $1 AND id <> $2 AND is_active AND role IN ('admin','sec_admin','super_admin','owner','administrator') FOR UPDATE) x`), c.Tenant.ID, id).Scan(&others); err != nil {
				return err
			}
			if others == 0 {
				return web.Refuse(409, "LAST_ADMIN", "This is the last administrator. Make somebody else an administrator first.")
			}
		}
		details := map[string]any{}
		set := func(col string, v any) error {
			_, err := tx.Exec(c, s.db.Registry.SQL("UPDATE {dashboard_user} SET "+col+" = $2, updated_at = now() WHERE id = $1"), id, v)
			return err
		}
		end := false
		if in.FullName != nil {
			if err := set("full_name", strings.TrimSpace(*in.FullName)); err != nil {
				return err
			}
			details["full_name"] = strings.TrimSpace(*in.FullName)
		}
		if in.Role != nil {
			if !authz.Known(*in.Role) {
				return web.Bad("Unknown role %q", *in.Role)
			}
			if err := set("role", *in.Role); err != nil {
				return err
			}
			details["role"] = map[string]string{"from": a.role, "to": *in.Role}
			end = true
		}
		if in.IsActive != nil {
			if err := set("is_active", *in.IsActive); err != nil {
				return err
			}
			details["is_active"] = *in.IsActive
			end = end || !*in.IsActive
		}
		if in.Password != nil {
			if a.method != "local_password" {
				return web.Bad("This person signs in with your company's provider")
			}
			pw, err := s.Open(*in.Password)
			if err != nil {
				return err
			}
			if err := CheckNewPassword(pw, a.email); err != nil {
				return web.Bad("%s", err.Error())
			}
			if err := set("password_hash", HashPassword(pw)); err != nil {
				return err
			}
			if err := set("must_change_password", true); err != nil {
				return err
			}
			details["password"], end = "reset", true
		}
		if in.ResetMFA {
			if _, err := tx.Exec(c, s.db.Registry.SQL(`UPDATE {dashboard_user} SET mfa_enabled = false, mfa_secret = NULL, mfa_pending_secret = NULL,
				mfa_recovery_hashes = '{}', updated_at = now() WHERE id = $1`), id); err != nil {
				return err
			}
			details["second_step"], end = "reset", true
		}
		if in.Unlock {
			if _, err := tx.Exec(c, s.db.Registry.SQL("UPDATE {dashboard_user} SET failed_login_count = 0, locked_until = NULL, updated_at = now() WHERE id = $1"), id); err != nil {
				return err
			}
			details["unlocked"] = true
		}
		if len(details) == 0 {
			return web.Bad("Nothing to change")
		}
		if end {
			except := ""
			if id == c.User.ID {
				except = c.User.SessionID
			}
			if err := s.endAll(c, tx, id, "changed_by_admin", except); err != nil {
				return err
			}
			s.drop(c.User.SessionID)
		}
		return audit.Write(c, tx, s.db.Registry, audit.By(c, "user.changed", "user", id, a.email, details))
	})
	return nil, err
}
