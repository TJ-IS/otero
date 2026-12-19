package httpapi

import (
	"encoding/json"
	"io"
	"net"
	"net/http"
	"strings"

	"github.com/TJ-IS/otero-go/internal/store"
)

// postClientActivity records an explicit page-view beacon.
func (s *Server) postClientActivity(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Path string `json:"path"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body)
	path := strings.TrimSpace(body.Path)
	if path == "" || len(path) > 500 || !strings.HasPrefix(path, "/") {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	info := authFrom(r.Context())
	accountID := 0
	address := ""
	if info != nil {
		accountID = info.AccountID
		address = info.Address
	}
	ip := r.Header.Get("X-Forwarded-For")
	if ip == "" {
		host, _, _ := net.SplitHostPort(r.RemoteAddr)
		ip = host
	} else {
		ip = strings.TrimSpace(strings.Split(ip, ",")[0])
	}
	_ = s.store.RecordActivity(r.Context(), store.ActivityInput{
		AccountID: accountID,
		Address:   address,
		IP:        ip,
		UserAgent: r.UserAgent(),
		Method:    "GET",
		Path:      path,
		Action:    "page.view",
		Meta:      map[string]any{"source": "client"},
	})
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) isEditor(r *http.Request) bool {
	info := authFrom(r.Context())
	return info != nil && info.CanEdit
}
