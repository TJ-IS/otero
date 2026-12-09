package httpapi

import (
	"net/http"

	"github.com/TJ-IS/otero-go/internal/store"
)

func (s *Server) getArticles(w http.ResponseWriter, r *http.Request) {
	q := queryMap(r)
	f, err := store.ParseFilters(q)
	if err != nil {
		if s.writeFilterError(w, err) {
			return
		}
		s.writeInternal(w, err)
		return
	}

	page, err := s.store.ListOpenArticles(r.Context(), store.ListItemsOptions{
		Filters:               f,
		Search:                f.Q,
		BasketOnly:            true,
		RequireDOIForArticles: true,
		TopLevelOnly:          true,
	})
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, page)
}
