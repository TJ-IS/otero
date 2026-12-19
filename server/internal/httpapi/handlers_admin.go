package httpapi

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
)

// AdminStorageConfig carries the non-secret storage settings the admin status
// page displays. The object store itself remains behind storage.Store.
type AdminStorageConfig struct {
	Type      string
	Root      string
	Endpoint  string
	Port      int
	UseSSL    bool
	Region    string
	Bucket    string
	AccessKey string
	SecretKey string
}

func (s *Server) registerAdminRoutes(r chi.Router) {
	r.Route("/api/admin", func(r chi.Router) {
		r.Use(s.requireEditorMiddleware)
		r.Get("/duplicates", s.getAdminDuplicates)
		r.Post("/duplicates/check", s.postAdminDuplicateCheck)
		r.Get("/status/postgres", s.getAdminPostgresStatus)
		r.Get("/status/r2", s.getAdminR2Status)
		r.Get("/status", s.getAdminSystemStatus)
		r.Get("/trash", s.getAdminTrash)
		r.Delete("/trash", s.deleteAdminTrash)
		r.Get("/reconcile", s.getAdminReconcile)
		r.Post("/reconcile/delete", s.postAdminReconcileDelete)
		r.Get("/accounts", s.getAdminAccounts)
		r.Patch("/accounts/{address}", s.patchAdminAccount)
		r.Get("/logs", s.getAdminLogs)
		r.Get("/health", s.getAdminHealth)
	})
}

func (s *Server) requireEditorMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		info := authFrom(r.Context())
		if info == nil {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		if !info.CanEdit {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "not an editor"})
			return
		}
		next.ServeHTTP(w, r)
	})
}

func adminLimit(raw string, fallback int) int {
	value, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || value <= 0 {
		return fallback
	}
	return value
}

func adminPage(raw string, fallback int) int {
	value, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || value <= 0 {
		return fallback
	}
	return value
}

func (s *Server) getAdminTrash(w http.ResponseWriter, r *http.Request) {
	page := adminPage(r.URL.Query().Get("page"), 1)
	pageSize := adminPage(r.URL.Query().Get("pageSize"), 50)
	if pageSize > 100 {
		pageSize = 100
	}
	result, err := s.store.GetTrash(r.Context(), page, pageSize)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) deleteAdminTrash(w http.ResponseWriter, r *http.Request) {
	result, err := s.store.EmptyTrash(r.Context())
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}
