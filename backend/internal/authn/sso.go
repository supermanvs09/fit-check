package authn

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math/big"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/web"
)

// Single sign-on with OpenID Connect: authorization code with PKCE, a state
// tied to the browser by a cookie, a nonce, and a checked ID token.

type provider struct {
	Issuer string `json:"issuer"`
	Auth   string `json:"authorization_endpoint"`
	Token  string `json:"token_endpoint"`
	JWKS   string `json:"jwks_uri"`
	keys   map[string]any
	at     time.Time
}

type oidcCache struct {
	mu sync.Mutex
	m  map[string]*provider
}

var ssoHTTP = &http.Client{Timeout: 10 * time.Second}

func getJSON(ctx context.Context, u string, v any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return err
	}
	res, err := ssoHTTP.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return fmt.Errorf("%s answered %d", req.URL.Host, res.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(v)
}

func (s *Service) provider(ctx context.Context, issuer string, fresh bool) (*provider, error) {
	s.oidc.mu.Lock()
	defer s.oidc.mu.Unlock()
	if p := s.oidc.m[issuer]; p != nil && !fresh && time.Since(p.at) < time.Hour {
		return p, nil
	}
	u, err := url.Parse(issuer)
	if err != nil || (u.Scheme != "https" && !(s.cfg.Dev && u.Scheme == "http")) {
		return nil, errors.New("issuer must be an https address")
	}
	var p provider
	if err := getJSON(ctx, strings.TrimRight(issuer, "/")+"/.well-known/openid-configuration", &p); err != nil {
		return nil, err
	}
	if p.Issuer != issuer {
		return nil, errors.New("issuer does not match its own configuration")
	}
	var set struct {
		Keys []struct{ Kty, Kid, Use, N, E, Crv, X, Y string }
	}
	if err := getJSON(ctx, p.JWKS, &set); err != nil {
		return nil, err
	}
	p.keys, p.at = map[string]any{}, time.Now()
	num := func(v string) *big.Int {
		b, _ := base64.RawURLEncoding.DecodeString(v)
		return new(big.Int).SetBytes(b)
	}
	for _, k := range set.Keys {
		if k.Use != "" && k.Use != "sig" {
			continue
		}
		switch {
		case k.Kty == "RSA":
			p.keys[k.Kid] = &rsa.PublicKey{N: num(k.N), E: int(num(k.E).Int64())}
		case k.Kty == "EC" && k.Crv == "P-256":
			p.keys[k.Kid] = &ecdsa.PublicKey{Curve: elliptic.P256(), X: num(k.X), Y: num(k.Y)}
		}
	}
	if s.oidc.m == nil {
		s.oidc.m = map[string]*provider{}
	}
	s.oidc.m[issuer] = &p
	return &p, nil
}

func (s *Service) redirectURI() string { return s.cfg.PublicURL + "/api/v1/auth/sso-callback" }

const ssoCookie = "nhi_sso"

func (s *Service) ssoRoutes(mux *http.ServeMux) {
	back := func(w http.ResponseWriter, r *http.Request, why string) {
		http.Redirect(w, r, s.cfg.PublicURL+"/login?sso="+url.QueryEscape(why), http.StatusSeeOther)
	}
	mux.HandleFunc("GET /api/v1/auth/sso/{slug}", func(w http.ResponseWriter, r *http.Request) {
		if ip := web.ClientIP(r); ip != nil && s.byIP.take(ip.String()) > 0 {
			back(w, r, "wait")
			return
		}
		t, err := s.db.TenantBySlug(r.Context(), r.PathValue("slug"))
		if err != nil || t == nil || t.Status != "active" || t.Settings.SSO == nil || t.Settings.SSO.Type != "oidc" {
			back(w, r, "unavailable")
			return
		}
		p, err := s.provider(r.Context(), t.Settings.SSO.Issuer, false)
		if err != nil {
			slog.Error("sso provider", "tenant", t.ID, "err", err)
			back(w, r, "unavailable")
			return
		}
		state, nonce, verifier := ids.Secret(24), ids.Secret(24), ids.Secret(40)
		if _, err := s.db.Pool.Exec(r.Context(), s.db.Registry.SQL(`INSERT INTO {sso_state} (state_hash, tenant_id, nonce, code_verifier, expires_at)
			VALUES ($1,$2,$3,$4, now() + interval '10 minutes')`), ids.Hash(state), t.ID, nonce, verifier); err != nil {
			slog.Error("sso state", "err", err)
			back(w, r, "unavailable")
			return
		}
		_, _ = s.db.Pool.Exec(r.Context(), s.db.Registry.SQL("DELETE FROM {sso_state} WHERE expires_at < now()"))
		// Lax: the provider sends the browser back from another site.
		http.SetCookie(w, &http.Cookie{Name: ssoCookie, Value: state, Path: "/api/v1/auth", MaxAge: 600, HttpOnly: true, Secure: !s.cfg.InsecureCookie, SameSite: http.SameSiteLaxMode})
		sum := sha256.Sum256([]byte(verifier))
		q := url.Values{"response_type": {"code"}, "client_id": {t.Settings.SSO.ClientID}, "redirect_uri": {s.redirectURI()}, "scope": {"openid email profile"},
			"state": {state}, "nonce": {nonce}, "code_challenge": {base64.RawURLEncoding.EncodeToString(sum[:])}, "code_challenge_method": {"S256"}}
		http.Redirect(w, r, p.Auth+"?"+q.Encode(), http.StatusSeeOther)
	})
	mux.HandleFunc("GET /api/v1/auth/sso-callback", func(w http.ResponseWriter, r *http.Request) {
		out, why := s.ssoReturn(r)
		http.SetCookie(w, &http.Cookie{Name: ssoCookie, Path: "/api/v1/auth", MaxAge: -1, HttpOnly: true, Secure: !s.cfg.InsecureCookie, SameSite: http.SameSiteLaxMode})
		if out == nil {
			back(w, r, why)
			return
		}
		s.setCookie(w, out.refresh, out.RefreshExpiresIn)
		http.Redirect(w, r, s.cfg.PublicURL+"/", http.StatusSeeOther)
	})
}

func (s *Service) ssoReturn(r *http.Request) (*Session, string) {
	ctx, q := r.Context(), r.URL.Query()
	state := q.Get("state")
	ck, err := r.Cookie(ssoCookie)
	if err != nil || state == "" || ck.Value != state {
		return nil, "expired"
	}
	var tid, nonce, verifier string
	err = s.db.Pool.QueryRow(ctx, s.db.Registry.SQL(`DELETE FROM {sso_state} WHERE state_hash = $1 AND expires_at > now()
		RETURNING tenant_id, nonce, code_verifier`), ids.Hash(state)).Scan(&tid, &nonce, &verifier)
	if err != nil {
		return nil, "expired"
	}
	if q.Get("code") == "" {
		return nil, "refused"
	}
	t, err := s.db.TenantByID(ctx, tid)
	if err != nil || t == nil || t.Status != "active" || t.Settings.SSO == nil {
		return nil, "unavailable"
	}
	email, err := s.exchange(ctx, t.Settings.SSO, q.Get("code"), verifier, nonce)
	if err != nil {
		slog.Error("sso exchange", "tenant", t.ID, "err", err)
		return nil, "refused"
	}
	var out *Session
	err = s.db.Tx(ctx, func(tx pgx.Tx) error {
		a, err := scanAccount(tx.QueryRow(ctx, s.db.Registry.SQL("SELECT "+accountCols+` FROM {dashboard_user}
			WHERE tenant_id = $1 AND lower(email) = lower($2) AND auth_method = 'sso_oidc' AND is_active FOR UPDATE`), t.ID, email))
		if err != nil || a == nil {
			return err
		}
		out, err = s.open(ctx, tx, r, t, a, "sso")
		return err
	})
	if err != nil {
		slog.Error("sso sign-in", "tenant", t.ID, "err", err)
		return nil, "unavailable"
	}
	if out == nil {
		return nil, "unknown"
	}
	return out, ""
}

func (s *Service) exchange(ctx context.Context, cfg *store.SSOSettings, code, verifier, nonce string) (string, error) {
	p, err := s.provider(ctx, cfg.Issuer, false)
	if err != nil {
		return "", err
	}
	form := url.Values{"grant_type": {"authorization_code"}, "code": {code}, "redirect_uri": {s.redirectURI()}, "client_id": {cfg.ClientID}, "code_verifier": {verifier}}
	if name, ok := strings.CutPrefix(cfg.SecretRef, "env:"); ok {
		form.Set("client_secret", os.Getenv(name))
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, p.Token, strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")
	res, err := ssoHTTP.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	var tok struct {
		IDToken string `json:"id_token"`
		Error   string `json:"error"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&tok); err != nil || tok.IDToken == "" {
		return "", fmt.Errorf("token endpoint answered %d %s", res.StatusCode, tok.Error)
	}
	var c struct {
		jwt.RegisteredClaims
		Nonce    string `json:"nonce"`
		Email    string `json:"email"`
		Verified *bool  `json:"email_verified"`
	}
	find := func(pr *provider) jwt.Keyfunc {
		return func(j *jwt.Token) (any, error) {
			kid, _ := j.Header["kid"].(string)
			if k, ok := pr.keys[kid]; ok {
				return k, nil
			}
			return nil, errors.New("unknown signing key")
		}
	}
	opts := []jwt.ParserOption{jwt.WithValidMethods([]string{"RS256", "ES256"}), jwt.WithIssuer(cfg.Issuer), jwt.WithAudience(cfg.ClientID), jwt.WithExpirationRequired(), jwt.WithLeeway(time.Minute)}
	if _, err := jwt.ParseWithClaims(tok.IDToken, &c, find(p), opts...); err != nil {
		// the provider may have changed its keys
		if p, err = s.provider(ctx, cfg.Issuer, true); err != nil {
			return "", err
		}
		if _, err := jwt.ParseWithClaims(tok.IDToken, &c, find(p), opts...); err != nil {
			return "", err
		}
	}
	if c.Nonce != nonce {
		return "", errors.New("nonce does not match")
	}
	if c.Email == "" || (c.Verified != nil && !*c.Verified) {
		return "", errors.New("no verified email in the ID token")
	}
	return c.Email, nil
}
