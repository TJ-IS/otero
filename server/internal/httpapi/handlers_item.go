package httpapi

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/TJ-IS/otero-go/internal/store"
)

func (s *Server) getItemByKey(w http.ResponseWriter, r *http.Request) {
	key := chiURLParam(r, "key")
	item, err := s.store.GetItemByKey(r.Context(), key)
	if err != nil {
		s.writeItemError(w, err, "item not found")
		return
	}
	writeJSON(w, http.StatusOK, item)
}

func (s *Server) getItemByDoi(w http.ResponseWriter, r *http.Request) {
	doi := r.URL.Query().Get("doi")
	item, err := s.store.GetItemByDoi(r.Context(), doi)
	if err != nil {
		if err.Error() == "doi is required" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "doi is required"})
			return
		}
		s.writeItemError(w, err, "item not found for doi")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"doi": doi, "item": item})
}

// chiURLParam reads a chi path parameter.
func chiURLParam(r *http.Request, name string) string { return chi.URLParam(r, name) }

var _ = store.ErrNotFound
