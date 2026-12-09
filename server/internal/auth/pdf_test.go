package auth

import (
	"testing"
	"time"
)

func TestPDFSignAndVerify(t *testing.T) {
	s := NewPDFSigner("pdf-secret", 600)
	out := s.Sign("ABCD1234")
	if out.AttachmentKey != "ABCD1234" {
		t.Fatalf("key = %q", out.AttachmentKey)
	}
	if out.TTLSec != 600 {
		t.Fatalf("ttl = %d", out.TTLSec)
	}
	// url shape must match /api/attachments/<key>/file?exp=..&sig=..
	if want := "/api/attachments/ABCD1234/file?exp="; len(out.URL) < len(want) || out.URL[:len(want)] != want {
		t.Fatalf("url = %q", out.URL)
	}

	exp := time.Now().Unix() + 600
	sig := s.sign("ABCD1234", exp)
	if !s.Verify("ABCD1234", exp, sig) {
		t.Fatal("fresh signature should verify")
	}
	if s.Verify("OTHERKEY", exp, sig) {
		t.Fatal("signature must not verify for a different key")
	}
	if s.Verify("ABCD1234", exp+1, sig) {
		t.Fatal("signature must not verify for a different expiry")
	}
}

func TestPDFVerifyRejectsExpired(t *testing.T) {
	s := NewPDFSigner("pdf-secret", 600)
	exp := time.Now().Unix() - 1
	if s.Verify("K", exp, s.sign("K", exp)) {
		t.Fatal("expired signature must be rejected")
	}
}

func TestPDFVerifyRejectsWrongSecret(t *testing.T) {
	a := NewPDFSigner("secret-a", 600)
	b := NewPDFSigner("secret-b", 600)
	exp := time.Now().Unix() + 600
	if b.Verify("K", exp, a.sign("K", exp)) {
		t.Fatal("signature from another secret must be rejected")
	}
}

// Cross-implementation check: this signature was produced by the Node
// signPdfAccess() with secret "test-cross-secret". The Go verifier must accept
// it, so a link minted before the migration keeps working.
func TestPDFVerifyAcceptsNodeSignature(t *testing.T) {
	s := NewPDFSigner("test-cross-secret", 600)
	const (
		key = "TESTKEY1"
		exp = int64(2112199837) // ~10y out, so the fixture does not rot
		sig = "QvDl2WuwpP_3ncDuMuxF99ICHr-1r0vn5RnN867OUSY"
	)
	if !s.Verify(key, exp, sig) {
		t.Fatal("Node-produced PDF signature rejected by the Go verifier")
	}
	if s.Verify(key, exp+1, sig) {
		t.Fatal("signature must not verify for a modified expiry")
	}
}
