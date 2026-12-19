package httpapi

import (
	"net/http"
	"strings"

	"github.com/TJ-IS/otero-go/internal/store"
)

func (s *Server) getAdminDuplicates(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	doi := strings.TrimSpace(query.Get("doi"))
	title := strings.TrimSpace(query.Get("title"))
	author := strings.TrimSpace(query.Get("author"))
	if doi == "" && title == "" && author == "" {
		result, err := s.store.GetAllDuplicates(r.Context())
		if err != nil {
			s.writeInternal(w, err)
			return
		}
		writeJSON(w, http.StatusOK, result)
		return
	}
	result, err := s.store.CheckDuplicates(
		r.Context(), doi, title, author, adminLimit(query.Get("limit"), 50))
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) postAdminDuplicateCheck(w http.ResponseWriter, r *http.Request) {
	var body struct {
		DOI     string `json:"doi"`
		Title   string `json:"title"`
		Authors []struct {
			LastName string `json:"lastName"`
		} `json:"authors"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid body"})
		return
	}
	author := ""
	if len(body.Authors) > 0 {
		author = body.Authors[0].LastName
	}
	matches, err := s.store.CheckDuplicates(r.Context(), body.DOI, body.Title, author, 10)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	byDOILen := adminSliceLen(matches.ByDOI)
	exactLen := 0
	if search, ok := matches.ByTitle.(store.DuplicateTitleSearch); ok {
		exactLen = len(search.Exact)
	}
	isDuplicate := byDOILen > 0 || exactLen > 0
	confidence := "low"
	if byDOILen > 0 {
		confidence = "high"
	} else if exactLen > 0 {
		confidence = "medium"
	}
	writeJSON(w, http.StatusOK, struct {
		IsDuplicate bool                        `json:"isDuplicate"`
		Confidence  string                      `json:"confidence"`
		Matches     store.DuplicateSearchResult `json:"matches"`
	}{isDuplicate, confidence, matches})
}

func adminSliceLen(value any) int {
	switch typed := value.(type) {
	case []store.DuplicateItem:
		return len(typed)
	case []store.DuplicateDOISummary:
		return len(typed)
	case []store.DuplicateTitleSummary:
		return len(typed)
	case []store.DuplicateAuthor:
		return len(typed)
	default:
		return 0
	}
}
