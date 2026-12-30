package config

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func clean(t *testing.T) {
	t.Helper()
	for _, kv := range os.Environ() {
		if k, _, _ := strings.Cut(kv, "="); strings.HasPrefix(k, "NHI_") {
			t.Setenv(k, "")
		}
	}
	t.Setenv("NHI_JWT_SECRET", strings.Repeat("s", 40))
}

func TestDatabaseFromFourSettings(t *testing.T) {
	clean(t)
	if _, err := Load(); err == nil || !strings.Contains(err.Error(), "NHI_DB_HOST") {
		t.Fatalf("without a database: %v", err)
	}
	t.Setenv("NHI_DB_HOST", "db.acme.example")
	t.Setenv("NHI_DB_USER", "app")
	t.Setenv("NHI_DB_PASSWORD", "p@ss/w:rd#?% 1")
	t.Setenv("NHI_ITDR_DB_NAME", "itdr")
	c, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	want := "postgres://app:p%40ss%2Fw%3Ard%23%3F%25%201@db.acme.example:5432/"
	if c.DatabaseURL != want+"nhi_db?sslmode=require" || c.ThreatsURL != want+"itdr?sslmode=require" {
		t.Errorf("%s\n%s", c.DatabaseURL, c.ThreatsURL)
	}
	t.Setenv("NHI_DATABASE_URL", "postgres://other/x")
	if c, _ = Load(); c.DatabaseURL != "postgres://other/x" {
		t.Errorf("a whole address comes first: %s", c.DatabaseURL)
	}
}

func TestFieldKeyAndCookie(t *testing.T) {
	clean(t)
	t.Setenv("NHI_DATABASE_URL", "postgres://x/y")
	load := func() *Config {
		c, err := Load()
		if err != nil {
			t.Fatal(err)
		}
		return c
	}
	a, b := load(), load()
	if len(a.FieldKey) != 32 || !bytes.Equal(a.FieldKey, b.FieldKey) || a.CheckServe() != nil {
		t.Error("the key has to be the same after every start")
	}
	t.Setenv("NHI_JWT_SECRET", strings.Repeat("t", 40))
	if bytes.Equal(a.FieldKey, load().FieldKey) {
		t.Error("another secret, the same key")
	}
	t.Setenv("NHI_JWT_SECRET", "short")
	if load().CheckServe() == nil {
		t.Error("a short secret is taken")
	}
	for at, open := range map[string]bool{"http://localhost:3000": true, "https://localhost": false, "http://nhi.acme.example": false, "https://nhi.acme.example": false, "http://localhost.evil.example": false} {
		t.Setenv("NHI_PUBLIC_URL", at)
		if load().InsecureCookie != open {
			t.Errorf("%s: cookie without HTTPS should be %v", at, open)
		}
	}
}

func TestFile(t *testing.T) {
	clean(t)
	at := filepath.Join(t.TempDir(), ".env")
	if err := File(at); err != nil {
		t.Errorf("no file: %v", err)
	}
	os.WriteFile(at, []byte("# a note\r\nNHI_TEST_A= plain \r\nNHI_TEST_B=\"with space\"\nNHI_TEST_C=x=y#z # why\nNHI_TEST_D=file\n"), 0o600)
	t.Setenv("NHI_TEST_D", "environment")
	for _, k := range []string{"NHI_TEST_A", "NHI_TEST_B", "NHI_TEST_C"} {
		t.Setenv(k, "") // put back after the test
		os.Unsetenv(k)
	}
	if err := File(at); err != nil {
		t.Fatal(err)
	}
	for k, want := range map[string]string{"NHI_TEST_A": "plain", "NHI_TEST_B": "with space", "NHI_TEST_C": "x=y#z", "NHI_TEST_D": "environment"} {
		if got := os.Getenv(k); got != want {
			t.Errorf("%s is %q", k, got)
		}
	}
	os.WriteFile(at, []byte("nonsense secret-value\n"), 0o600)
	if err := File(at); err == nil || strings.Contains(err.Error(), "secret-value") {
		t.Errorf("a broken line: %v", err)
	}
}
