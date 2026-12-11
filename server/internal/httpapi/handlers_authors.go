package httpapi

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/TJ-IS/otero-go/internal/store"
)

func (s *Server) getAuthorGraph(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	minPapers, present, failure := graphIntegerParam(query, "minPapers", 3, 1, 1000)
	if present && failure != "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": failure})
		return
	}
	minCollaborations, present, failure := graphIntegerParam(query, "minCollaborations", 1, 1, 100)
	if present && failure != "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": failure})
		return
	}
	yearFrom, hasYearFrom, failure := graphIntegerParam(query, "yearFrom", 0, 1500, 2099)
	if hasYearFrom && failure != "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": failure})
		return
	}
	yearTo, hasYearTo, failure := graphIntegerParam(query, "yearTo", 0, 1500, 2099)
	if hasYearTo && failure != "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": failure})
		return
	}

	journalValues, hasJournal := query["journal"]
	if hasJournal && len(journalValues) != 1 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "journal must be a single value"})
		return
	}
	journal := ""
	if hasJournal {
		journal = strings.TrimSpace(journalValues[0])
	}
	if journal != "" && !isBasketJournal(journal) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "journal must be an AIS Basket journal"})
		return
	}
	if hasYearFrom && hasYearTo && yearFrom > yearTo {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "yearFrom must be less than or equal to yearTo"})
		return
	}

	opts := store.CoauthorGraphOptions{
		MinPapers:             minPapers,
		MinCollaborations:     minCollaborations,
		MaxNodes:              600,
		Journal:               journal,
		RequireDOIForArticles: !s.isEditor(r),
	}
	if hasYearFrom {
		opts.YearFrom = &yearFrom
	}
	if hasYearTo {
		opts.YearTo = &yearTo
	}
	result, err := s.store.GetCoauthorGraph(r.Context(), opts)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

// graphIntegerParam returns the parsed value, whether the parameter was
// present, and a validation error. Empty values use the fallback just like the
// existing API.
func graphIntegerParam(values map[string][]string, name string, fallback, minValue, maxValue int) (int, bool, string) {
	items, ok := values[name]
	if !ok {
		return fallback, false, ""
	}
	if len(items) != 1 {
		return 0, true, name + " must be an integer"
	}
	raw := items[0]
	if raw == "" {
		return fallback, false, ""
	}
	if !allDigits(raw) {
		return 0, true, name + " must be an integer"
	}
	parsed, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || parsed < int64(minValue) || parsed > int64(maxValue) {
		return 0, true, fmt.Sprintf("%s must be between %d and %d", name, minValue, maxValue)
	}
	return int(parsed), true, ""
}

func allDigits(value string) bool {
	if value == "" {
		return false
	}
	for _, char := range value {
		if char < '0' || char > '9' {
			return false
		}
	}
	return true
}

func isBasketJournal(name string) bool {
	for _, journal := range store.BasketJournals {
		if journal == name {
			return true
		}
	}
	return false
}
