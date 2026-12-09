// Package auth implements wallet signature authentication, JWT issuing and
// signed PDF URLs.
package auth

import (
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/crypto"
)

var addressRe = regexp.MustCompile(`^0x[a-fA-F0-9]{40}$`)

// ErrInvalidAddress is returned for anything that is not a 20-byte hex address.
var ErrInvalidAddress = errors.New("invalid address")

// IsAddress ports viem's isAddress().
func IsAddress(s string) bool { return addressRe.MatchString(s) }

// NormalizeAddress ports viem's getAddress(): it validates and returns the
// EIP-55 checksummed form.
func NormalizeAddress(s string) (string, error) {
	if !IsAddress(s) {
		return "", ErrInvalidAddress
	}
	return common.HexToAddress(s).Hex(), nil
}

// BuildSignMessage ports buildSignMessage() exactly.
//
// The wording and the single blank line between the address and the nonce are
// part of the signed payload: any change invalidates every existing signature.
func BuildSignMessage(address, nonce string) string {
	return fmt.Sprintf(
		"Otero wants you to sign in with your Ethereum account:\n%s\n\nNonce: %s",
		address, nonce)
}

// VerifyWalletSignature checks an EIP-191 personal_sign signature over the
// Otero login message and returns the checksummed signer address.
//
// viem's verifyMessage() accepts both 65-byte (r||s||v) and EIP-2098 compact
// 64-byte signatures; go-ethereum's SigToPub only handles the former, so the
// compact form is expanded first.
func VerifyWalletSignature(address, nonce, signature string) (string, error) {
	normalized, err := NormalizeAddress(address)
	if err != nil {
		return "", err
	}

	sig, err := hexDecode(signature)
	if err != nil {
		return "", fmt.Errorf("decode signature: %w", err)
	}
	if len(sig) == 64 {
		expanded := make([]byte, 65)
		copy(expanded[:64], sig[:64])
		expanded[64] = sig[32] >> 7
		sig = expanded
	}
	if len(sig) != 65 {
		return "", errors.New("signature must be 65 bytes")
	}
	if sig[64] >= 27 {
		sig[64] -= 27
	}

	message := BuildSignMessage(normalized, nonce)
	hash := crypto.Keccak256([]byte(fmt.Sprintf(
		"\x19Ethereum Signed Message:\n%d%s", len(message), message)))

	pubKey, err := crypto.SigToPub(hash, sig)
	if err != nil {
		return "", fmt.Errorf("recover public key: %w", err)
	}
	recovered := crypto.PubkeyToAddress(*pubKey).Hex()

	if !strings.EqualFold(recovered, normalized) {
		return "", errors.New("signature does not match address")
	}
	return normalized, nil
}

func hexDecode(s string) ([]byte, error) {
	s = strings.TrimPrefix(strings.TrimPrefix(s, "0x"), "0X")
	if len(s)%2 != 0 {
		return nil, errors.New("odd-length hex")
	}
	out := make([]byte, len(s)/2)
	for i := 0; i < len(out); i++ {
		hi, err := hexVal(s[i*2])
		if err != nil {
			return nil, err
		}
		lo, err := hexVal(s[i*2+1])
		if err != nil {
			return nil, err
		}
		out[i] = hi<<4 | lo
	}
	return out, nil
}

func hexVal(c byte) (byte, error) {
	switch {
	case c >= '0' && c <= '9':
		return c - '0', nil
	case c >= 'a' && c <= 'f':
		return c - 'a' + 10, nil
	case c >= 'A' && c <= 'F':
		return c - 'A' + 10, nil
	}
	return 0, errors.New("invalid hex digit")
}
