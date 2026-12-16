package httpapi

import (
	"net/http"
	"strings"

	"github.com/TJ-IS/otero-go/internal/store"
)

func (s *Server) getJournalMissingPDFDOIs(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	journal := strings.TrimSpace(query.Get("journal"))
	if journal == "" || len(query["journal"]) != 1 || query.Has("journals") {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "a single journal is required"})
		return
	}
	years, err := s.store.JournalMissingPDFDOIs(r.Context(), journal)
	if err != nil {
		if !s.writeFilterError(w, err) {
			s.writeInternal(w, err)
		}
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Journal string                 `json:"journal"`
		Years   []store.MissingPDFYear `json:"years"`
	}{journal, years})
}

func (s *Server) getArticles(w http.ResponseWriter, r *http.Request) {
	q := queryMap(r)
	f, err := store.CurrentScope(r.Context()).ParseFilters(q)
	if err != nil {
		if s.writeFilterError(w, err) {
			return
		}
		s.writeInternal(w, err)
		return
	}

	f.HasPDF = q["hasPdf"]
	f.HasFullText = q["hasFullText"]
	f.YearStatus = q["yearStatus"]
	page, err := s.store.ListOpenArticles(r.Context(), store.ListItemsOptions{
		Filters: f,
		Search:  f.Q,

		RequireDOIForArticles: true,
		TopLevelOnly:          true,
	})
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, page)
}
