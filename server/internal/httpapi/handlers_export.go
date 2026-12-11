package httpapi

import (
	"net/http"
	"strings"

	"github.com/TJ-IS/otero-go/internal/store"
)

// exportPageSize matches the Node implementation's 200-per-page batching.
const exportPageSize = 200

func (s *Server) getArticlesExport(w http.ResponseWriter, r *http.Request) {
	q := queryMap(r)

	format := strings.ToLower(q["format"])
	if format == "" {
		format = "bibtex"
	}
	if format != "bibtex" && format != "ris" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "format must be bibtex or ris"})
		return
	}

	f, err := store.ParseFilters(q)
	if err != nil {
		if s.writeStoreError(w, err) {
			return
		}
		s.writeInternal(w, err)
		return
	}

	// The export always pages at 200 and sorts by date, ignoring page/pageSize.
	opts := store.ListItemsOptions{
		Filters: store.Filters{
			Journal:  f.Journal,
			Journals: f.Journals,
			YearFrom: f.YearFrom,
			YearTo:   f.YearTo,
			Type:     f.Type,
			Page:     1,
			PageSize: exportPageSize,
			Q:        f.Q,
		},
		Search:                f.Q,
		BasketOnly:            true,
		RequireDOIForArticles: true,
	}

	first, err := s.store.ListOpenArticles(r.Context(), opts)
	if err != nil {
		s.writeInternal(w, err)
		return
	}

	parts := make([]string, 0, first.TotalPages)
	appendPage := func(page *store.ArticlePage) {
		if len(page.Items) == 0 {
			return
		}
		if format == "ris" {
			parts = append(parts, store.ToRisBatch(page.Items))
		} else {
			parts = append(parts, store.ToBibtexBatch(page.Items))
		}
	}
	appendPage(first)

	for pageNo := 2; pageNo <= first.TotalPages; pageNo++ {
		opts.Filters.Page = pageNo
		page, err := s.store.ListOpenArticles(r.Context(), opts)
		if err != nil {
			s.writeInternal(w, err)
			return
		}
		appendPage(page)
	}

	content := strings.Join(parts, "\n\n")
	count := 0
	for _, p := range parts {
		// Count entries by their record separators to fill X-Export-Count.
		count += strings.Count(p, "\n\n") + 1
	}
	if len(parts) == 0 {
		count = 0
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
