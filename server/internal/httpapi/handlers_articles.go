package httpapi

import (
	"net/http"

	"github.com/TJ-IS/otero-go/internal/store"
)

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
