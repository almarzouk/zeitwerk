package auth

import (
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestPasswordRoundTrip(t *testing.T) {
	h, err := HashPassword("Geheim-123!")
	if err != nil {
		t.Fatal(err)
	}
	if !VerifyPassword(h, "Geheim-123!") {
		t.Fatal("expected match")
	}
	if VerifyPassword(h, "geheim-123!") {
		t.Fatal("expected mismatch")
	}
	if VerifyPassword("garbage", "x") {
		t.Fatal("garbage hash must not verify")
	}
}

func TestTokens(t *testing.T) {
	s := NewSigner([]byte("0123456789abcdef0123456789abcdef"))
	uid := uuid.New()
	tok, err := s.Issue(uid, Claims{TenantID: uuid.New(), Role: "hr"}, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	got, c, err := s.Verify(tok)
	if err != nil || got != uid || c.Role != "hr" {
		t.Fatalf("verify: %v %v %+v", err, got, c)
	}
	expired, _ := s.Issue(uid, Claims{Role: "hr"}, time.Now().Add(-time.Hour))
	if _, _, err := s.Verify(expired); err == nil {
		t.Fatal("expired token accepted")
	}
	other := NewSigner([]byte("ffffffffffffffffffffffffffffffff"))
	if _, _, err := other.Verify(tok); err == nil {
		t.Fatal("token from another secret accepted")
	}
}
