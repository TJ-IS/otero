package auth

import (
	"testing"

	"github.com/ethereum/go-ethereum/crypto"
)

// signMessage produces an EIP-191 personal_sign signature, mirroring what a
// wallet (and viem's signMessage) does.
func signMessage(t *testing.T, privHex, message string) (address, signature string) {
	t.Helper()
	key, err := crypto.HexToECDSA(privHex)
	if err != nil {
		t.Fatalf("parse key: %v", err)
	}
	addr := crypto.PubkeyToAddress(key.PublicKey).Hex()

	hash := crypto.Keccak256([]byte("\x19Ethereum Signed Message:\n" + itoa(len(message)) + message))
	sig, err := crypto.Sign(hash, key)
	if err != nil {
		t.Fatalf("sign: %v", err)
	}
	return addr, "0x" + hexString(sig)
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var b []byte
	for n > 0 {
		b = append([]byte{byte('0' + n%10)}, b...)
		n /= 10
	}
	return string(b)
}

func hexString(b []byte) string {
	const digits = "0123456789abcdef"
	out := make([]byte, len(b)*2)
	for i, v := range b {
		out[i*2] = digits[v>>4]
		out[i*2+1] = digits[v&0x0f]
	}
	return string(out)
}

// Anvil/Hardhat's well-known first test key.
const testPriv = "ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"

func TestVerifyWalletSignature(t *testing.T) {
	nonce := "0123456789abcdef"
	addr, sig := signMessage(t, testPriv, BuildSignMessage(mustNormalize(t, addrFor(testPriv)), nonce))

	got, err := VerifyWalletSignature(addr, nonce, sig)
	if err != nil {
		t.Fatalf("verify: %v", err)
	}
	if got != addr {
		t.Fatalf("got %s want %s", got, addr)
	}
}

func TestVerifyRejectsWrongNonce(t *testing.T) {
	addr := addrFor(testPriv)
	_, sig := signMessage(t, testPriv, BuildSignMessage(addr, "aaa"))
	if _, err := VerifyWalletSignature(addr, "bbb", sig); err == nil {
		t.Fatal("expected failure for a different nonce")
	}
}

func TestVerifyRejectsDifferentSigner(t *testing.T) {
	addr, sig := signMessage(t, testPriv, BuildSignMessage(addrFor(testPriv), "n1"))
	other := "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
	if _, err := VerifyWalletSignature(other, "n1", sig); err == nil {
		t.Fatal("expected failure when the recovered address differs")
	}
	_ = addr
}

func TestBuildSignMessageExact(t *testing.T) {
	const addr = "0x7d7984e2ea378465a0e759df675f9d295e566017"
	want := "Otero wants you to sign in with your Ethereum account:\n" + addr + "\n\nNonce: abc123"
	if got := BuildSignMessage(addr, "abc123"); got != want {
		t.Fatalf("message mismatch:\ngot  %q\nwant %q", got, want)
	}
}

func TestIsAddress(t *testing.T) {
	cases := map[string]bool{
		"0x7d7984e2ea378465a0e759df675f9d295e566017": true,
		"0x7D7984E2EA378465A0E759DF675F9D295E566017": true,
		"0x7d7984e2ea378465a0e759df675f9d295e56601":  false, // 39 hex chars
		"7d7984e2ea378465a0e759df675f9d295e566017":   false, // no 0x
		"": false,
	}
	for in, want := range cases {
		if got := IsAddress(in); got != want {
			t.Errorf("IsAddress(%q) = %v want %v", in, got, want)
		}
	}
}

func addrFor(privHex string) string {
	key, err := crypto.HexToECDSA(privHex)
	if err != nil {
		panic(err)
	}
	return crypto.PubkeyToAddress(key.PublicKey).Hex()
}

func mustNormalize(t *testing.T, addr string) string {
	t.Helper()
	n, err := NormalizeAddress(addr)
	if err != nil {
		t.Fatalf("normalize: %v", err)
	}
	return n
}
