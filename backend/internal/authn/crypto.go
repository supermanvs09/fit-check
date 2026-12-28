package authn

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/x509"
	"encoding/base32"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"

	"golang.org/x/crypto/argon2"
	"golang.org/x/crypto/bcrypt"
)

// ── passwords ───────────────────────────────────────────────────────────

const (
	argonTime    = 2
	argonMemory  = 19 * 1024
	argonThreads = 1
)

// HashPassword makes an Argon2id hash.
func HashPassword(pw string) string {
	salt := make([]byte, 16)
	_, _ = rand.Read(salt)
	key := argon2.IDKey([]byte(pw), salt, argonTime, argonMemory, argonThreads, 32)
	b := base64.RawStdEncoding
	return fmt.Sprintf("$argon2id$v=19$m=%d,t=%d,p=%d$%s$%s", argonMemory, argonTime, argonThreads, b.EncodeToString(salt), b.EncodeToString(key))
}

// VerifyPassword checks a password against an Argon2id or bcrypt hash.
func VerifyPassword(hash, pw string) bool {
	if strings.HasPrefix(hash, "$2") {
		return bcrypt.CompareHashAndPassword([]byte(hash), []byte(pw)) == nil
	}
	parts := strings.Split(hash, "$")
	if len(parts) != 6 || parts[1] != "argon2id" {
		return false
	}
	var m, t uint32
	var p uint8
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &m, &t, &p); err != nil || m > 1<<20 || t > 16 || p == 0 || t == 0 {
		return false
	}
	salt, err1 := base64.RawStdEncoding.DecodeString(parts[4])
	want, err2 := base64.RawStdEncoding.DecodeString(parts[5])
	if err1 != nil || err2 != nil || len(want) < 16 {
		return false
	}
	got := argon2.IDKey([]byte(pw), salt, t, m, p, uint32(len(want)))
	return subtle.ConstantTimeCompare(got, want) == 1
}

// dummyHash is compared when there is no such user, so that both answers
// take the same time.
var dummyHash = HashPassword("not a password anybody has")

// CheckNewPassword says what is wrong with a new password, or nothing.
func CheckNewPassword(pw, email string) error {
	switch {
	case len([]rune(pw)) < MinPassword:
		return errors.New("Use at least 12 characters")
	case len(pw) > 200:
		return errors.New("Use at most 200 characters")
	}
	lower := strings.ToLower(pw)
	if name, _, _ := strings.Cut(strings.ToLower(email), "@"); len(name) >= 4 && strings.Contains(lower, name) {
		return errors.New("Leave your email address out of the password")
	}
	distinct := map[rune]bool{}
	for _, r := range lower {
		distinct[r] = true
	}
	if len(distinct) < 6 {
		return errors.New("Use more different characters")
	}
	for _, common := range []string{"password", "qwerty", "123456", "letmein", "welcome"} {
		if strings.Contains(lower, common) {
			return errors.New("This password is easy to guess")
		}
	}
	return nil
}

// ── sealed passwords ────────────────────────────────────────────────────

const sealPrefix = "v1."

var errSeal = errors.New("sealed value could not be opened")

// Sealer opens values a browser encrypted to the server's public key.
type Sealer struct{ key *ecdh.PrivateKey }

// NewSealer uses a PKCS#8 P-256 key, or makes one that lives as long as the
// process.
func NewSealer(pkcs8 []byte) (*Sealer, error) {
	if len(pkcs8) == 0 {
		k, err := ecdh.P256().GenerateKey(rand.Reader)
		return &Sealer{k}, err
	}
	k, err := x509.ParsePKCS8PrivateKey(pkcs8)
	if err != nil {
		return nil, errors.New("NHI_SEAL_KEY is not a PKCS#8 key")
	}
	ec, ok := k.(interface {
		ECDH() (*ecdh.PrivateKey, error)
	})
	if !ok {
		return nil, errors.New("NHI_SEAL_KEY is not a P-256 key")
	}
	ek, err := ec.ECDH()
	if err != nil || ek.Curve() != ecdh.P256() {
		return nil, errors.New("NHI_SEAL_KEY is not a P-256 key")
	}
	return &Sealer{ek}, nil
}

// PublicKey is the raw public point in base64.
func (s *Sealer) PublicKey() string {
	return base64.StdEncoding.EncodeToString(s.key.PublicKey().Bytes())
}

func sealKey(shared, eph, pub []byte) ([]byte, error) {
	return hkdf.Key(sha256.New, shared, append(append([]byte{}, eph...), pub...), "nhi-seal-v1", 32)
}

// Open returns the plain text of a sealed value; a value without the prefix
// is returned as it is, for clients that rely on TLS alone.
func (s *Sealer) Open(v string) (string, error) {
	if !strings.HasPrefix(v, sealPrefix) {
		return v, nil
	}
	parts := strings.Split(strings.TrimPrefix(v, sealPrefix), ".")
	if len(parts) != 3 {
		return "", errSeal
	}
	var raw [3][]byte
	for i, p := range parts {
		b, err := base64.RawURLEncoding.DecodeString(p)
		if err != nil {
			return "", errSeal
		}
		raw[i] = b
	}
	eph, err := ecdh.P256().NewPublicKey(raw[0])
	if err != nil {
		return "", errSeal
	}
	shared, err := s.key.ECDH(eph)
	if err != nil {
		return "", errSeal
	}
	key, err := sealKey(shared, raw[0], s.key.PublicKey().Bytes())
	if err != nil {
		return "", errSeal
	}
	g, err := gcm(key)
	if err != nil || len(raw[1]) != g.NonceSize() {
		return "", errSeal
	}
	out, err := g.Open(nil, raw[1], raw[2], []byte("nhi-seal-v1"))
	if err != nil {
		return "", errSeal
	}
	return string(out), nil
}

func gcm(key []byte) (cipher.AEAD, error) {
	b, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(b)
}

// ── values encrypted at rest ────────────────────────────────────────────

func encryptField(key []byte, plain, about string) (string, error) {
	g, err := gcm(key)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, g.NonceSize())
	_, _ = rand.Read(nonce)
	return "e1." + base64.RawStdEncoding.EncodeToString(g.Seal(nonce, nonce, []byte(plain), []byte(about))), nil
}

func decryptField(key []byte, v, about string) (string, error) {
	g, err := gcm(key)
	if err != nil {
		return "", err
	}
	raw, err := base64.RawStdEncoding.DecodeString(strings.TrimPrefix(v, "e1."))
	if err != nil || !strings.HasPrefix(v, "e1.") || len(raw) < g.NonceSize() {
		return "", errors.New("stored value could not be read")
	}
	out, err := g.Open(nil, raw[:g.NonceSize()], raw[g.NonceSize():], []byte(about))
	if err != nil {
		return "", errors.New("stored value could not be read")
	}
	return string(out), nil
}

// ── one-time codes (RFC 6238) ───────────────────────────────────────────

var b32 = base32.StdEncoding.WithPadding(base32.NoPadding)

func newTOTPSecret() string {
	b := make([]byte, 20)
	_, _ = rand.Read(b)
	return b32.EncodeToString(b)
}

func totpAt(secret string, step int64) string {
	key, err := b32.DecodeString(secret)
	if err != nil {
		return ""
	}
	var msg [8]byte
	binary.BigEndian.PutUint64(msg[:], uint64(step))
	m := hmac.New(sha1.New, key)
	m.Write(msg[:])
	sum := m.Sum(nil)
	o := sum[len(sum)-1] & 0x0f
	n := binary.BigEndian.Uint32(sum[o:o+4]) & 0x7fffffff
	return fmt.Sprintf("%06d", n%1_000_000)
}

// checkTOTP accepts the current code and its neighbours, and returns the step
// that matched so that a code cannot be used twice.
func checkTOTP(secret, code string, now time.Time, lastStep int64) (int64, bool) {
	code = strings.ReplaceAll(strings.TrimSpace(code), " ", "")
	if len(code) != 6 {
		return 0, false
	}
	step := now.Unix() / 30
	for _, s := range []int64{step, step - 1, step + 1} {
		if s > lastStep && subtle.ConstantTimeCompare([]byte(totpAt(secret, s)), []byte(code)) == 1 {
			return s, true
		}
	}
	return 0, false
}

func totpURL(secret, email, workspace string) string {
	label := url.PathEscape("Deep Algorithms:" + email + " (" + workspace + ")")
	return "otpauth://totp/" + label + "?secret=" + secret + "&issuer=" + url.QueryEscape("Deep Algorithms") + "&digits=6&period=30"
}
