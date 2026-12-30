// Package config reads the settings of the service from the environment.
package config

import (
	"crypto/hkdf"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"net"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Config is everything the service can be told from outside.
type Config struct {
	Addr           string
	DatabaseURL    string
	RegistrySchema string
	JWTSecret      []byte
	AccessTTL      time.Duration
	RefreshTTL     time.Duration
	IdleMinutes    int // a browser that nobody uses signs out after this long; 0 never
	SessionMax     time.Duration
	FieldKey       []byte // encrypts MFA seeds at rest
	SealKey        []byte // P-256 private key for sealed passwords; empty = made at start
	BaseDomain     string // app.example.com: acme.app.example.com is workspace "acme"
	PublicURL      string // where the console is reached, for single sign-on
	AllowedOrigins []string
	TrustedProxy   bool // take the client address from X-Real-IP
	InsecureCookie bool // development over plain http only
	RunWorker      bool
	SecretDir      string // files with the sign-ins of readers, one folder per workspace
	PrivateTargets bool   // connections may point into private networks
	AssessmentURL  string // the service that analyses uploaded logs; empty: cases can only be read
	Dev            bool
}

var identifier = regexp.MustCompile(`^[a-z_][a-z0-9_]{0,62}$`)

// SafeIdentifier reports whether a name may be used as a schema name.
func SafeIdentifier(s string) bool {
	return identifier.MatchString(s) && !strings.HasPrefix(s, "pg_") && s != "information_schema"
}

func env(key, def string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return def
}

func envInt(key string, def, min, max int) (int, error) {
	raw := env(key, "")
	if raw == "" {
		return def, nil
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n < min || n > max {
		return 0, fmt.Errorf("%s must be a number from %d to %d", key, min, max)
	}
	return n, nil
}

func envBool(key string, def bool) bool {
	switch strings.ToLower(env(key, "")) {
	case "1", "true", "yes", "on":
		return true
	case "0", "false", "no", "off":
		return false
	}
	return def
}

func envKey(key string, size int) ([]byte, error) {
	raw := env(key, "")
	if raw == "" {
		return nil, nil
	}
	b, err := base64.StdEncoding.DecodeString(raw)
	if err != nil {
		return nil, fmt.Errorf("%s must be base64", key)
	}
	if size > 0 && len(b) != size {
		return nil, fmt.Errorf("%s must be %d bytes", key, size)
	}
	return b, nil
}

// Load reads and checks the settings. It refuses to start on a weak one.
func Load() (*Config, error) {
	c := &Config{
		Addr:           env("NHI_ADDR", ":8080"),
		RegistrySchema: env("NHI_REGISTRY_SCHEMA", "on_prem_tenant_records"),
		BaseDomain:     strings.ToLower(env("NHI_BASE_DOMAIN", "")),
		PublicURL:      strings.TrimRight(env("NHI_PUBLIC_URL", "http://localhost:3000"), "/"),
		TrustedProxy:   envBool("NHI_TRUSTED_PROXY", false),
		RunWorker:      envBool("NHI_RUN_WORKER", true),
		SecretDir:      env("NHI_SECRET_DIR", "/run/secrets/nhi"),
		PrivateTargets: envBool("NHI_PRIVATE_ENDPOINTS", false),
		Dev:            envBool("NHI_DEV", false),
	}
	if c.AssessmentURL = strings.TrimRight(env("NHI_ASSESSMENT_SERVICE_URL", ""), "/"); c.AssessmentURL != "" {
		if u, err := url.Parse(c.AssessmentURL); err != nil || u.Host == "" || u.Scheme != "http" && u.Scheme != "https" || u.RawQuery != "" {
			return nil, errors.New("NHI_ASSESSMENT_SERVICE_URL must be an address such as http://10.0.0.5:8765")
		}
	}
	for _, o := range strings.Split(env("NHI_ALLOWED_ORIGINS", ""), ",") {
		if o = strings.TrimSpace(o); o != "" {
			c.AllowedOrigins = append(c.AllowedOrigins, o)
		}
	}
	if err := c.database(); err != nil {
		return nil, err
	}
	// a browser on the same computer needs no HTTPS; everybody else does
	at, _ := url.Parse(c.PublicURL)
	c.InsecureCookie = envBool("NHI_INSECURE_COOKIE", at != nil && at.Scheme == "http" && (at.Hostname() == "localhost" || at.Hostname() == "127.0.0.1"))
	if !SafeIdentifier(c.RegistrySchema) {
		return nil, errors.New("NHI_REGISTRY_SCHEMA is not a valid schema name")
	}
	access, err := envInt("NHI_JWT_ACCESS_TTL_MINUTES", 15, 1, 1440)
	if err != nil {
		return nil, err
	}
	refresh, err := envInt("NHI_JWT_REFRESH_TTL_HOURS", 24, 1, 2160)
	if err != nil {
		return nil, err
	}
	idle, err := envInt("NHI_SESSION_IDLE_MINUTES", 30, 0, 1440)
	if err != nil {
		return nil, err
	}
	c.IdleMinutes = idle
	max, err := envInt("NHI_SESSION_MAX_HOURS", 720, 1, 2160)
	if err != nil {
		return nil, err
	}
	c.AccessTTL, c.RefreshTTL, c.SessionMax = time.Duration(access)*time.Minute, time.Duration(refresh)*time.Hour, time.Duration(max)*time.Hour
	c.JWTSecret = []byte(env("NHI_JWT_SECRET", ""))
	if c.FieldKey, err = envKey("NHI_FIELD_KEY", 32); err != nil {
		return nil, err
	}
	if c.FieldKey == nil && len(c.JWTSecret) >= 32 {
		// without a key of its own it follows from the other secret, always the same
		if c.FieldKey, err = hkdf.Key(sha256.New, c.JWTSecret, nil, "nhi second-step secrets", 32); err != nil {
			return nil, err
		}
	}
	if c.SealKey, err = envKey("NHI_SEAL_KEY", 0); err != nil {
		return nil, err
	}
	return c, nil
}

// CheckServe holds the settings only the web server needs.
func (c *Config) CheckServe() error {
	if len(c.JWTSecret) < 32 {
		return errors.New("NHI_JWT_SECRET must be a random text of at least 32 characters")
	}
	return nil
}

// database puts the address together from the same four settings the service
// before this one had. A whole address in NHI_DATABASE_URL comes first.
func (c *Config) database() error {
	if c.DatabaseURL = env("NHI_DATABASE_URL", ""); c.DatabaseURL != "" {
		return nil
	}
	host, name, user, pw := env("NHI_DB_HOST", ""), env("NHI_DB_NAME", "nhi_db"), env("NHI_DB_USER", ""), env("NHI_DB_PASSWORD", "")
	if host == "" || user == "" {
		return errors.New("the database is not set: NHI_DB_HOST, NHI_DB_NAME, NHI_DB_USER and NHI_DB_PASSWORD (or NHI_DATABASE_URL)")
	}
	if _, _, err := net.SplitHostPort(host); err != nil {
		host = net.JoinHostPort(strings.Trim(host, "[]"), env("NHI_DB_PORT", "5432"))
	}
	c.DatabaseURL = (&url.URL{Scheme: "postgres", User: url.UserPassword(user, pw), Host: host, Path: "/" + name, RawQuery: url.Values{"sslmode": {env("NHI_DB_SSLMODE", "require")}}.Encode()}).String()
	return nil
}

// File reads settings from a file such as .env. What is set in the environment
// stays, and a file that is not there is no error.
func File(path string) error {
	raw, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	for i, line := range strings.Split(strings.TrimPrefix(string(raw), "\ufeff"), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || line[0] == '#' {
			continue
		}
		key, v, ok := strings.Cut(strings.TrimPrefix(line, "export "), "=")
		key, v = strings.TrimSpace(key), strings.TrimSpace(v)
		if !ok || key == "" {
			return fmt.Errorf("%s, line %d is not NAME=value", path, i+1)
		}
		if len(v) > 1 && (v[0] == '"' || v[0] == '\'') && v[len(v)-1] == v[0] {
			v = v[1 : len(v)-1]
		} else if at := strings.Index(v, " #"); at >= 0 {
			v = strings.TrimSpace(v[:at]) // a remark behind the value, read the way Docker does
		}
		if _, set := os.LookupEnv(key); !set {
			if err := os.Setenv(key, v); err != nil {
				return err
			}
		}
	}
	return nil
}
