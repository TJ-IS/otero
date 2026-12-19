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
	if err := s.store.LoadItemResources(r.Context(), item); err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Item *store.ItemJSON `json:"item"`
	}{item})
}

func (s *Server) getItemByDoi(w http.ResponseWriter, r *http.Request) {
	doi := store.NormalizeDOI(r.URL.Query().Get("doi"))
	item, err := s.store.GetItemByDoi(r.Context(), doi)
	if err != nil {
		if err.Error() == "doi is required" {
			s.writeFilterError(w, store.InvalidParameter("doi", "doi is required", "Supply a DOI or a doi.org URL"))
			return
		}
		s.writeItemError(w, err, "item not found for doi")
		return
	}
	if err := s.store.LoadItemResources(r.Context(), item); err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		DOI  string          `json:"doi"`
		Item *store.ItemJSON `json:"item"`
	}{doi, item})
}

// chiURLParam reads a chi path parameter.
func chiURLParam(r *http.Request, name string) string { return chi.URLParam(r, name) }
