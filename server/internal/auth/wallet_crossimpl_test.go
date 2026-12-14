package auth

import "testing"

// Signature produced by viem's account.signMessage() in Node, for the message
// BuildSignMessage(addr, "crosscheck1234"). This proves the Go verifier agrees
// with the implementation the frontend actually uses, not just with itself.
const (
	viemAddress   = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
	viemNonce     = "crosscheck1234"
	viemSignature = "0x48d626f2283c325b80d6db39c85912ca5e7ca5160b4c1e7d120c243e093d655d71db28b6694d3d28f81e98f045ddc4c76c5611014f00c28c5be4ccc679ba96b91b"
)

func TestVerifySignatureFromViem(t *testing.T) {
	got, err := VerifyWalletSignature(viemAddress, viemNonce, viemSignature)
	if err != nil {
		t.Fatalf("viem signature rejected: %v", err)
	}
	if got != viemAddress {
		t.Fatalf("got %s want %s", got, viemAddress)
	}
}

func TestVerifySignatureFromViemRejectsWrongNonce(t *testing.T) {
	if _, err := VerifyWalletSignature(viemAddress, "different", viemSignature); err == nil {
		t.Fatal("expected rejection when the nonce differs")
	}
}
