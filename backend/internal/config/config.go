// Package config reads the settings of the service from the environment.
package config

import (
	"encoding/base64"
	"errors"
	"fmt"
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
	ThreatsURL     string // the database with the incidents, if it is another one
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
		DatabaseURL:    env("NHI_DATABASE_URL", ""),
		ThreatsURL:     env("NHI_ITDR_DATABASE_URL", ""),
		RegistrySchema: env("NHI_REGISTRY_SCHEMA", "on_prem_tenant_records"),
		BaseDomain:     strings.ToLower(env("NHI_BASE_DOMAIN", "")),
		PublicURL:      strings.TrimRight(env("NHI_PUBLIC_URL", "http://localhost:3000"), "/"),
		TrustedProxy:   envBool("NHI_TRUSTED_PROXY", false),
		InsecureCookie: envBool("NHI_INSECURE_COOKIE", false),
		RunWorker:      envBool("NHI_RUN_WORKER", true),
		SecretDir:      env("NHI_SECRET_DIR", "/run/secrets/nhi"),
		PrivateTargets: envBool("NHI_PRIVATE_ENDPOINTS", false),
		Dev:            envBool("NHI_DEV", false),
	}
	for _, o := range strings.Split(env("NHI_ALLOWED_ORIGINS", ""), ",") {
		if o = strings.TrimSpace(o); o != "" {
			c.AllowedOrigins = append(c.AllowedOrigins, o)
		}
	}
	if c.DatabaseURL == "" {
		return nil, errors.New("NHI_DATABASE_URL is not set")
	}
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
	if c.SealKey, err = envKey("NHI_SEAL_KEY", 0); err != nil {
		return nil, err
	}
	return c, nil
}

// CheckServe holds the settings only the web server needs.
func (c *Config) CheckServe() error {
	if len(c.JWTSecret) < 32 {
		return errors.New("NHI_JWT_SECRET must be at least 32 characters (try: openssl rand -base64 48)")
	}
	if c.FieldKey == nil {
		return errors.New("NHI_FIELD_KEY is not set (32 bytes in base64, try: openssl rand -base64 32)")
	}
	return nil
}
