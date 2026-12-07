// Package auth implements password hashing, access tokens and refresh tokens.
package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"golang.org/x/crypto/argon2"
)

// Argon2id parameters (OWASP recommendation: m=19 MiB, t=2, p=1).
const (
	argonTime    = 2
	argonMemory  = 19 * 1024
	argonThreads = 1
	argonKeyLen  = 32
)

// HashPassword returns an encoded Argon2id hash.
func HashPassword(pw string) (string, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	key := argon2.IDKey([]byte(pw), salt, argonTime, argonMemory, argonThreads, argonKeyLen)
	return fmt.Sprintf("$argon2id$v=19$m=%d,t=%d,p=%d$%s$%s", argonMemory, argonTime, argonThreads,
		base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(key)), nil
}

// VerifyPassword checks pw against an encoded hash in constant time.
func VerifyPassword(encoded, pw string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[1] != "argon2id" {
		return false
	}
	var m uint32
	var t uint32
	var p uint8
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &m, &t, &p); err != nil {
		return false
	}
	salt, err1 := base64.RawStdEncoding.DecodeString(parts[4])
	want, err2 := base64.RawStdEncoding.DecodeString(parts[5])
	if err1 != nil || err2 != nil {
		return false
	}
	got := argon2.IDKey([]byte(pw), salt, t, m, p, uint32(len(want)))
	return subtle.ConstantTimeCompare(got, want) == 1
}

// dummyHash lets failed lookups spend the same time as real ones.
var dummyHash, _ = HashPassword("timing-equaliser")

// BurnTime runs one hash verification to equalise timing for unknown users.
func BurnTime(pw string) { VerifyPassword(dummyHash, pw) }

// Claims are the access token contents.
type Claims struct {
	TenantID   uuid.UUID `json:"tid"`
	Role       string    `json:"role"`
	EmployeeID uuid.UUID `json:"emp,omitempty"`
	Demo       bool      `json:"demo,omitempty"`
	jwt.RegisteredClaims
}

// AccessTTL is the lifetime of access tokens.
const AccessTTL = 15 * time.Minute

// RefreshTTL is the lifetime of refresh tokens.
const RefreshTTL = 30 * 24 * time.Hour

// Signer issues and verifies tokens.
type Signer struct{ secret []byte }

// NewSigner returns a signer.
func NewSigner(secret []byte) *Signer { return &Signer{secret: secret} }

// Issue returns a signed access token.
func (s *Signer) Issue(userID uuid.UUID, c Claims, now time.Time) (string, error) {
	c.RegisteredClaims = jwt.RegisteredClaims{
		Subject:   userID.String(),
		IssuedAt:  jwt.NewNumericDate(now),
		ExpiresAt: jwt.NewNumericDate(now.Add(AccessTTL)),
		Issuer:    "zeitwerk",
		ID:        uuid.NewString(),
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, c).SignedString(s.secret)
}

// Verify parses a token and returns its claims.
func (s *Signer) Verify(token string) (uuid.UUID, *Claims, error) {
	c := &Claims{}
	_, err := jwt.ParseWithClaims(token, c, func(t *jwt.Token) (any, error) { return s.secret, nil },
		jwt.WithValidMethods([]string{"HS256"}), jwt.WithIssuer("zeitwerk"), jwt.WithLeeway(5*time.Second))
	if err != nil {
		return uuid.Nil, nil, err
	}
	uid, err := uuid.Parse(c.Subject)
	if err != nil {
		return uuid.Nil, nil, errors.New("bad subject")
	}
	return uid, c, nil
}

// NewOpaqueToken returns a random URL-safe token and its SHA-256 hash.
func NewOpaqueToken() (string, []byte, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", nil, err
	}
	tok := base64.RawURLEncoding.EncodeToString(b)
	return tok, HashToken(tok), nil
}

// HashToken hashes an opaque token for storage.
func HashToken(tok string) []byte {
	h := sha256.Sum256([]byte(tok))
	return h[:]
}

// RandomPassword returns a random 24-character password.
func RandomPassword() (string, error) {
	b := make([]byte, 18)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}
