package httpapi

import (
	"net/http"
	"strings"

	"github.com/TJ-IS/otero-go/internal/store"
)

func (s *Server) getArticlesExport(w http.ResponseWriter, r *http.Request) {
	q := queryMap(r)

	format := strings.ToLower(q["format"])
	if format == "" {
		format = "bibtex"
	}
	if format != "bibtex" && format != "ris" {
		s.writeFilterError(w, store.InvalidParameter("format", "format must be bibtex or ris", "Use format=bibtex or format=ris"))
		return
	}

	f, err := store.CurrentScope(r.Context()).ParseFilters(q)
	if err != nil {
		if s.writeFilterError(w, err) {
			return
		}
		s.writeInternal(w, err)
		return
	}

	content, count, err := s.store.ExportItems(r.Context(), store.ListItemsOptions{
		Filters: f, Search: f.Q, RequireDOIForArticles: true, SortField: "date",
	}, format)
	if err != nil {
		s.writeInternal(w, err)
		return
	}

	ext := "bib"
	contentType := "application/x-bibtex"
	if format == "ris" {
		ext = "ris"
		contentType = "application/x-research-info-systems"
	}
	w.Header().Set("X-Export-Count", itoa(count))
	w.Header().Set("Content-Disposition", `attachment; filename="otero-open-export.`+ext+`"`)
	w.Header().Set("Content-Type", contentType+"; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(content))
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var b [20]byte
	i := len(b)
	for n > 0 {
		i--
		b[i] = byte('0' + n%10)
		n /= 10
	}
	return string(b[i:])
}
