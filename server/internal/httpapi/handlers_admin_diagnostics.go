package httpapi

import (
	"net/http"

	"github.com/TJ-IS/otero-go/internal/store"
)

func (s *Server) getAdminLogs(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	page := adminPage(query.Get("page"), 1)
	pageSize := adminPage(query.Get("pageSize"), 50)
	logs, total, err := s.store.ListActivityLogs(r.Context(), struct {
		Page, PageSize                  int
		Address, Action, Path, From, To string
	}{
		Page: page, PageSize: pageSize,
		Address: query.Get("address"), Action: query.Get("action"), Path: query.Get("path"),
		From: query.Get("from"), To: query.Get("to"),
	})
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Logs     []store.ActivityLog `json:"logs"`
		Total    int                 `json:"total"`
		Page     int                 `json:"page"`
		PageSize int                 `json:"pageSize"`
	}{logs, total, page, min(pageSize, 100)})
}

func (s *Server) getAdminHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, struct {
		OK        bool     `json:"ok"`
		Features  []string `json:"features"`
		Timestamp string   `json:"timestamp"`
	}{
		OK: true,
		Features: []string{
			"duplicate-detection", "postgres-status", "r2-status",
			"system-monitoring", "trash-management", "storage-reconciliation",
			"accounts", "activity-logs",
		},
		Timestamp: store.ISOTimestamp(),
	})
}
