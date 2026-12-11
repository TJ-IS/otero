package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/TJ-IS/otero-go/internal/auth"
	"github.com/TJ-IS/otero-go/internal/store"
)

// authContextKey avoids collisions with other context values.
type authContextKey struct{}

// authInfo is what optionalAuth() attaches to a request.
type authInfo struct {
	Address   string
	Role      string
	CanEdit   bool
	AccountID int
}

// optionalAuth mirrors the Node middleware: a valid Bearer token attaches the
// caller's identity, anything else leaves the request anonymous. It never
// rejects; downstream handlers decide.
func (s *Server) optionalAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if hdr := r.Header.Get("Authorization"); strings.HasPrefix(hdr, "Bearer ") {
			if claims, err := s.tokens.Verify(strings.TrimPrefix(hdr, "Bearer ")); err == nil {
				// Re-read the account so a role change takes effect at once,
				// matching verifyToken().
				acc, err := s.store.EnsureAccount(r.Context(), claims.Address,
					store.IsBootstrapAddress(s.editorWhitelist, claims.Address))
				if err == nil && acc != nil {
					info := &authInfo{
						Address:   acc.Address,
						Role:      acc.Role,
						CanEdit:   acc.CanEdit,
						AccountID: acc.AccountID,
					}
					r = r.WithContext(withAuth(r.Context(), info))
				}
			}
		}
		next.ServeHTTP(w, r)
	})
}

// requireEditor ports requireEditor(): 401 when anonymous, 403 when signed in
// without the admin role.
func (s *Server) requireEditor(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		info := authFrom(r.Context())
		if info == nil {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		if !info.CanEdit {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "not an editor"})
			return
		}
		next(w, r)
	}
}

// editorWriteGate mirrors the Node middleware: every mutating /api request is
// editor-only except the auth, activity beacon, Merkle verification, and chat
// endpoints. Applying this centrally also covers routes that still fall
// through to the operations service.
func (s *Server) editorWriteGate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
			next.ServeHTTP(w, r)
			return
		}
		path := r.URL.Path
		if path != "/api" && !strings.HasPrefix(path, "/api/") {
			next.ServeHTTP(w, r)
			return
		}
		if strings.HasPrefix(path, "/api/auth") ||
			strings.HasPrefix(path, "/api/merkle/verify") ||
			strings.HasPrefix(path, "/api/activity") ||
			isPublicChatWrite(path) {
			next.ServeHTTP(w, r)
			return
		}
		s.requireEditor(next.ServeHTTP)(w, r)
	})
}

func isPublicChatWrite(path string) bool {
	rest, ok := strings.CutPrefix(path, "/api/items/")
	if !ok {
		return false
	}
	parts := strings.Split(rest, "/")
	return len(parts) == 2 && parts[0] != "" && parts[1] == "chat"
}

// getNonce serves GET /api/auth/nonce.
func (s *Server) getNonce(w http.ResponseWriter, r *http.Request) {
	address := r.URL.Query().Get("address")
	if !auth.IsAddress(address) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid address"})
		return
	}
	normalized, err := auth.NormalizeAddress(address)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid address"})
		return
	}

	nonce, err := randomNonce()
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	s.nonces.Issue(normalized, nonce)

	writeJSON(w, http.StatusOK, struct {
		Nonce   string `json:"nonce"`
		Message string `json:"message"`
	}{nonce, auth.BuildSignMessage(normalized, nonce)})
}

// postVerify serves POST /api/auth/verify.
func (s *Server) postVerify(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Address   string `json:"address"`
		Nonce     string `json:"nonce"`
		Signature string `json:"signature"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid body"})
		return
	}
	if !auth.IsAddress(body.Address) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid address"})
		return
	}
	if body.Nonce == "" || body.Signature == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "nonce and signature are required"})
		return
	}

	// Consume the nonce before verifying: a nonce is single-use whether or not
	// the signature turns out to be valid.
	normalized, err := auth.NormalizeAddress(body.Address)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid address"})
		return
	}
	if !s.nonces.Consume(normalized, body.Nonce) {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid signature"})
		return
	}
	verified, err := auth.VerifyWalletSignature(normalized, body.Nonce, body.Signature)
	if err != nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid signature"})
		return
	}

	bootstrap := store.IsBootstrapAddress(s.editorWhitelist, verified)
	acc, err := s.store.RecordLogin(r.Context(), verified, bootstrap)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	token, err := s.tokens.Sign(auth.Claims{
		Address: acc.Address,
		CanEdit: acc.CanEdit,
		Role:    acc.Role,
	})
	if err != nil {
		s.writeInternal(w, err)
		return
	}

	writeJSON(w, http.StatusOK, struct {
		Address string `json:"address"`
		Role    string `json:"role"`
		CanEdit bool   `json:"canEdit"`
		Token   string `json:"token"`
	}{acc.Address, acc.Role, acc.CanEdit, token})
}

// getMe serves GET /api/auth/me.
func (s *Server) getMe(w http.ResponseWriter, r *http.Request) {
	hdr := r.Header.Get("Authorization")
	if !strings.HasPrefix(hdr, "Bearer ") {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	claims, err := s.tokens.Verify(strings.TrimPrefix(hdr, "Bearer "))
	if err != nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid token"})
		return
	}
	acc, err := s.store.EnsureAccount(r.Context(), claims.Address,
		store.IsBootstrapAddress(s.editorWhitelist, claims.Address))
	if err != nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid token"})
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Address string `json:"address"`
		Role    string `json:"role"`
		CanEdit bool   `json:"canEdit"`
	}{acc.Address, acc.Role, acc.CanEdit})
}

// randomNonce produces 16 hex characters, matching generateNonce()'s width.
func randomNonce() (string, error) {
	b := make([]byte, 8)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

// decodeJSONBody reads and decodes a JSON request body.
func decodeJSONBody(r *http.Request, dst any) error {
	return json.NewDecoder(r.Body).Decode(dst)
}

func withAuth(ctx context.Context, info *authInfo) context.Context {
	return context.WithValue(ctx, authContextKey{}, info)
}

func authFrom(ctx context.Context) *authInfo {
	v, _ := ctx.Value(authContextKey{}).(*authInfo)
	return v
}
