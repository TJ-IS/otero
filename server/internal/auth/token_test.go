package auth

import (
	"testing"
	"time"
)

const testSecret = "local-test-secret-not-for-production"

// Token produced by jose's SignJWT in Node with the same secret, payload
// {address, canEdit:true, role:"admin"}, HS256. The fixture expires in 2100
// so the interoperability check outlives a normal seven-day session.
const joseToken = "eyJhbGciOiJIUzI1NiJ9.eyJhZGRyZXNzIjoiMHhmMzlGZDZlNTFhYWQ4OEY2RjRjZTZhQjg4MjcyNzljZmZGYjkyMjY2IiwiY2FuRWRpdCI6dHJ1ZSwicm9sZSI6ImFkbWluIiwiaWF0IjoxNzk2ODM5NzU0LCJleHAiOjQxMDI0NDQ4MDB9.akIdpTSWiVQBR673fYW96TWxwtxtcYln7VcytiqkSbI"

func TestVerifyTokenFromJose(t *testing.T) {
	ts := NewTokenService(testSecret, 7*24*3600)
	c, err := ts.Verify(joseToken)
	if err != nil {
		t.Fatalf("jose token rejected: %v", err)
	}
	if c.Address != "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" {
		t.Fatalf("address = %q", c.Address)
	}
	if c.Role != "admin" || !c.CanEdit {
		t.Fatalf("role=%q canEdit=%v", c.Role, c.CanEdit)
	}
}

func TestVerifyTokenRejectsWrongSecret(t *testing.T) {
	ts := NewTokenService("a-different-secret", 3600)
	if _, err := ts.Verify(joseToken); err == nil {
		t.Fatal("expected rejection with a different secret")
	}
}

func TestVerifyTokenRejectsGarbage(t *testing.T) {
	ts := NewTokenService(testSecret, 3600)
	for _, bad := range []string{"", "not.a.token", "eyJhbGciOiJub25lIn0.e30."} {
		if _, err := ts.Verify(bad); err == nil {
			t.Errorf("expected rejection for %q", bad)
		}
	}
}

func TestSignVerifyRoundTrip(t *testing.T) {
	ts := NewTokenService(testSecret, 3600)
	tok, err := ts.Sign(Claims{Address: "0xabc", Role: "user", CanEdit: false})
	if err != nil {
		t.Fatalf("sign: %v", err)
	}
	c, err := ts.Verify(tok)
	if err != nil {
		t.Fatalf("verify: %v", err)
	}
	if c.Address != "0xabc" || c.Role != "user" || c.CanEdit {
		t.Fatalf("claims mismatch: %+v", c)
	}
}

func TestNonceIsSingleUse(t *testing.T) {
	ns := NewNonceStore(300)
	addr := "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
	ns.Issue(addr, "n1")

	if !ns.Consume(addr, "n1") {
		t.Fatal("first consume should succeed")
	}
	if ns.Consume(addr, "n1") {
		t.Fatal("second consume must fail: nonces are single-use")
	}
}

func TestNonceExpires(t *testing.T) {
	ns := NewNonceStore(1)
	addr := "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
	ns.Issue(addr, "short")
	time.Sleep(1100 * time.Millisecond)
	if ns.Consume(addr, "short") {
		t.Fatal("expired nonce must be rejected")
	}
}

func TestNonceIsCaseInsensitiveOnAddress(t *testing.T) {
	ns := NewNonceStore(300)
	ns.Issue("0xF39FD6E51AAD88F6F4CE6AB8827279CFFFB92266", "n")
	if !ns.Consume("0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266", "n") {
		t.Fatal("address comparison must ignore case")
	}
}
