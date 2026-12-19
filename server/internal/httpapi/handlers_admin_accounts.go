package httpapi

import (
	"errors"
	"net/http"

	"github.com/TJ-IS/otero-go/internal/auth"
	"github.com/TJ-IS/otero-go/internal/store"
)

func (s *Server) getAdminAccounts(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	page := adminPage(query.Get("page"), 1)
	pageSize := adminPage(query.Get("pageSize"), 50)
	accounts, total, err := s.store.ListAccounts(r.Context(), page, pageSize, query.Get("q"))
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	for i := range accounts {
		accounts[i].Bootstrap = store.IsBootstrapAddress(s.editorWhitelist, accounts[i].Address)
		accounts[i].CanEdit = accounts[i].Role == "admin"
	}
	bootstrap := []string{}
	for _, address := range s.editorWhitelist {
		if normalized, err := auth.NormalizeAddress(address); err == nil {
			bootstrap = append(bootstrap, normalized)
		}
	}
	writeJSON(w, http.StatusOK, struct {
		Accounts           []store.Account `json:"accounts"`
		Total              int             `json:"total"`
		Page               int             `json:"page"`
		PageSize           int             `json:"pageSize"`
		BootstrapAddresses []string        `json:"bootstrapAddresses"`
	}{accounts, total, page, min(pageSize, 100), bootstrap})
}

func (s *Server) patchAdminAccount(w http.ResponseWriter, r *http.Request) {
	address, err := auth.NormalizeAddress(chiURLParam(r, "address"))
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "account not found"})
		return
	}
	var body struct {
		Role string `json:"role"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid body"})
		return
	}
	before, err := s.store.AccountByAddress(r.Context(), address)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	bootstrap := store.IsBootstrapAddress(s.editorWhitelist, address)
	account, err := s.store.SetAccountRole(r.Context(), address, body.Role, bootstrap)
	switch {
	case errors.Is(err, store.ErrInvalidRole):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	case errors.Is(err, store.ErrBootstrapAdminDemotion):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	case errors.Is(err, store.ErrLastAdmin):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	case err != nil:
		s.writeInternal(w, err)
		return
	case account == nil:
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "account not found"})
		return
	}
	account.Bootstrap = bootstrap
	if before != nil && before.Role != account.Role {
		info := authFrom(r.Context())
		entry := store.ActivityInput{
			Method: "PATCH", Path: r.URL.EscapedPath(), StatusCode: http.StatusOK,
			Action: "admin.role",
			Meta: map[string]any{
				"target": account.Address, "from": before.Role, "to": account.Role,
			},
		}
		if info != nil {
			entry.AccountID = info.AccountID
			entry.Address = info.Address
		}
		if err := s.store.RecordActivity(r.Context(), entry); err != nil {
			s.log.Warn("record admin role activity", "err", err)
		}
	}
	writeJSON(w, http.StatusOK, struct {
		Account *store.Account `json:"account"`
	}{account})
}
