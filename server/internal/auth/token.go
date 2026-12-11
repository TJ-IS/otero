package auth

import (
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// ErrInvalidToken is returned for malformed, expired or unsigned tokens.
var ErrInvalidToken = errors.New("invalid token")

// TokenService issues and verifies the HS256 session tokens.
//
// The token shape must match the Node implementation (jose SignJWT with
// alg HS256, iat and a numeric exp) so an existing browser session keeps
// working across the migration.
type TokenService struct {
	secret []byte
	ttl    time.Duration
}

// NewTokenService builds a signer. ttlSec mirrors OTERO_AUTH_JWT_TTL_SEC
// (default one week).
func NewTokenService(secret string, ttlSec int64) *TokenService {
	if ttlSec <= 0 {
		ttlSec = 60 * 60 * 24 * 7
	}
	return &TokenService{secret: []byte(secret), ttl: time.Duration(ttlSec) * time.Second}
}

// Claims is the payload signed into the token.
type Claims struct {
	Address string `json:"address"`
	CanEdit bool   `json:"canEdit"`
	Role    string `json:"role"`
}

// Sign issues a token for the given account state.
func (s *TokenService) Sign(c Claims) (string, error) {
	now := time.Now()
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"address": c.Address,
		"canEdit": c.CanEdit,
		"role":    c.Role,
		"iat":     now.Unix(),
		"exp":     now.Add(s.ttl).Unix(),
	})
	return tok.SignedString(s.secret)
}

// Verify parses and validates a token, returning its claims.
//
// Only the signature and expiry are checked here; the caller re-reads the
// account so a role change takes effect immediately, matching verifyToken().
func (s *TokenService) Verify(raw string) (*Claims, error) {
	parsed, err := jwt.Parse(raw, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, fmt.Errorf("unexpected signing method %v", t.Header["alg"])
		}
		return s.secret, nil
	}, jwt.WithValidMethods([]string{"HS256"}))
	if err != nil || !parsed.Valid {
		return nil, ErrInvalidToken
	}

	mc, ok := parsed.Claims.(jwt.MapClaims)
	if !ok {
		return nil, ErrInvalidToken
	}
	addr, _ := mc["address"].(string)
	if addr == "" {
		return nil, ErrInvalidToken
	}
	canEdit, _ := mc["canEdit"].(bool)
	role, _ := mc["role"].(string)
	return &Claims{Address: addr, CanEdit: canEdit, Role: role}, nil
}

// NonceStore holds single-use login nonces with an expiry.
//
// Node keeps these in an in-memory Map with a sweeper; the semantics that
// matter are that a nonce is single-use and expires.
type NonceStore struct {
	mu        sync.Mutex
	ttl       time.Duration
	entries   map[string]nonceEntry
	lastSweep time.Time
}

type nonceEntry struct {
	address   string
	expiresAt time.Time
}

// NewNonceStore builds a store with the given TTL.
func NewNonceStore(ttlSec int64) *NonceStore {
	if ttlSec <= 0 {
		ttlSec = 300
	}
	return &NonceStore{ttl: time.Duration(ttlSec) * time.Second, entries: map[string]nonceEntry{}}
}

// Issue records a nonce for the address.
func (n *NonceStore) Issue(address, nonce string) {
	n.mu.Lock()
	defer n.mu.Unlock()
	n.sweepLocked()
	n.entries[nonceKey(address, nonce)] = nonceEntry{
		address:   address,
		expiresAt: time.Now().Add(n.ttl),
	}
}

// Consume removes and validates a nonce. A nonce can only be used once.
func (n *NonceStore) Consume(address, nonce string) bool {
	n.mu.Lock()
	defer n.mu.Unlock()
	key := nonceKey(address, nonce)
	e, ok := n.entries[key]
	if !ok {
		return false
	}
	delete(n.entries, key)
	return time.Now().Before(e.expiresAt)
}

func (n *NonceStore) sweepLocked() {
	now := time.Now()
	if now.Sub(n.lastSweep) < time.Minute {
		return
	}
	n.lastSweep = now
	for k, e := range n.entries {
		if now.After(e.expiresAt) {
			delete(n.entries, k)
		}
	}
}

func nonceKey(address, nonce string) string { return lower(address) + ":" + nonce }

func lower(s string) string {
	out := []byte(s)
	for i, c := range out {
		if c >= 'A' && c <= 'Z' {
			out[i] = c + 32
		}
	}
	return string(out)
}
