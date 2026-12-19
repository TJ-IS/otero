package httpapi

import (
	"errors"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"github.com/TJ-IS/otero-go/internal/store"
)

func (s *Server) getInternalAuthor(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(chiURLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid author id"})
		return
	}
	if r.URL.Query().Has("page") || r.URL.Query().Has("pageSize") {
		filters := store.Filters{Page: clampQueryInt(r.URL.Query().Get("page"), 1, 1, math.MaxInt32), PageSize: clampQueryInt(r.URL.Query().Get("pageSize"), 20, 1, 100)}
		page, err := s.store.ListAuthorItems(r.Context(), id, filters)
		if errors.Is(err, store.ErrNotFound) {
			writeJSON(w, 404, map[string]string{"error": "author not found"})
			return
		}
		if err != nil {
			s.writeInternal(w, err)
			return
		}
		writeJSON(w, 200, page)
		return
	}
	detail, err := s.store.GetInternalAuthorDetail(r.Context(), id)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "author not found"})
		return
	}
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	items, err := s.store.AuthorRecords(r.Context(), detail.ItemIDs)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	sort.SliceStable(items, func(i, j int) bool {
		left, _ := items[i].Fields.Get("date")
		right, _ := items[j].Fields.Get("date")
		return strings.Compare(right, left) < 0
	})
	if !store.CurrentScope(r.Context()).Maintenance() && len(items) == 0 {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "author not found"})
		return
	}
	writeJSON(w, http.StatusOK, struct {
		ID    int              `json:"id"`
		Name  string           `json:"name"`
		Items []store.ItemJSON `json:"items"`
	}{detail.ID, detail.Name, items})
}

func clampQueryInt(raw string, def, minValue, maxValue int) int {
	n, err := strconv.Atoi(raw)
	if err != nil {
		n = def
	}
	if n < minValue {
		return minValue
	}
	if n > maxValue {
		return maxValue
	}
	return n
}

func (s *Server) getAuthorAnalytics(w http.ResponseWriter, r *http.Request) {
	topN := clampQueryInt(r.URL.Query().Get("topN"), 25, 5, 100)
	coreN := clampQueryInt(r.URL.Query().Get("coreN"), 5, 3, 20)
	analytics, err := s.store.GetAuthorAnalytics(r.Context(), topN, coreN)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, analytics)
}
