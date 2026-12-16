package httpapi

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/TJ-IS/otero-go/internal/store"
)

// Internal (non-open) read-only API. These endpoints serve the web UI and are
// scoped independently from editor permissions.

// internalFilters parses the internal query parameters, which differ from the
// open API: pageSize defaults to 100 and there is a topLevel switch.
func internalFilters(r *http.Request) store.Filters {
	q := r.URL.Query()
	f := store.Filters{Page: 1, PageSize: 100, HasPDF: q.Get("hasPdf"), HasFullText: q.Get("hasFullText"), YearStatus: q.Get("yearStatus")}

	if v := q.Get("page"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			f.Page = n
		}
	}
	if v := q.Get("pageSize"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			// listItems clamps to 200 max, 1 min.
			if n < 1 {
				n = 1
			}
			if n > 200 {
				n = 200
			}
			f.PageSize = n
		}
	}
	f.Journal = strings.TrimSpace(q.Get("journal"))
	// The internal API calls the free-text parameter `search`; `q` is the open
	// API's name and is deliberately not read here.
	f.Q = strings.TrimSpace(q.Get("search"))
	if v := strings.TrimSpace(q.Get("type")); v != "" {
		f.Type = v
	}
	// year filters only accept 1500..2099 in the internal API.
	parseYear := func(key string) *int {
		raw := strings.TrimSpace(q.Get(key))
		if raw == "" {
			return nil
		}
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1500 || n > 2099 {
			return nil
		}
		return &n
	}
	f.YearFrom = parseYear("yearFrom")
	f.YearTo = parseYear("yearTo")
	if y := parseYear("year"); y != nil {
		if f.YearFrom == nil || *y > *f.YearFrom {
			f.YearFrom = y
		}
		if f.YearTo == nil || *y < *f.YearTo {
			f.YearTo = y
		}
	}
	return f
}

// getInternalItems serves GET /api/items.
func (s *Server) getInternalItems(w http.ResponseWriter, r *http.Request) {
	info := authFrom(r.Context())
	isEditor := info != nil && info.CanEdit

	f := internalFilters(r)

	// Non-editors asking for 待归档 get an empty page rather than an error.
	if f.Journal == store.UnfiledName && !isEditor {
		writeJSON(w, http.StatusOK, struct {
			Items      []store.ItemJSON `json:"items"`
			Total      int              `json:"total"`
			Page       int              `json:"page"`
			PageSize   int              `json:"pageSize"`
			TotalPages int              `json:"totalPages"`
		}{Items: []store.ItemJSON{}, Page: 1, PageSize: 100})
		return
	}

	sortField := defaultStr(r.URL.Query().Get("sortField"), "dateModified")
	libraryRows := r.URL.Query().Get("view") == "library" && sortField == "dateModified"

	page, err := s.store.ListInternalItems(r.Context(), store.ListItemsOptions{
		Filters: f,
		Search:  f.Q,

		RequireDOIForArticles: !isEditor,
		LibraryRows:           libraryRows,
		// allowDeleted(): an explicit true/1 only, so the default excludes them.
		IncludeDeleted: isEditor && isTrueFlag(r.URL.Query().Get("includeDeleted")),
		// topLevel defaults to TRUE: only a literal false/0 turns it off.
		TopLevelOnly: !isEditor || defaultTrue(r.URL.Query().Get("topLevel")),
		Collection:   r.URL.Query().Get("collection"),
		SortField:    sortField,
		SortDir:      defaultStr(r.URL.Query().Get("sortDir"), "desc"),
	})
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	if libraryRows {
		type row struct {
			Key       string               `json:"key"`
			Fields    *store.OrderedObject `json:"fields"`
			Creators  []store.Creator      `json:"creators"`
			Resources *store.ItemResources `json:"resources,omitempty"`
		}
		items := make([]row, len(page.Items))
		for i, item := range page.Items {
			items[i] = row{item.Key, item.Fields, item.Creators, item.Resources}
		}
		writeJSON(w, http.StatusOK, struct {
			Items      []row `json:"items"`
			Total      int   `json:"total"`
			Page       int   `json:"page"`
			PageSize   int   `json:"pageSize"`
			TotalPages int   `json:"totalPages"`
		}{items, page.Total, page.Page, page.PageSize, page.TotalPages})
		return
	}
	writeJSON(w, http.StatusOK, page)
}

// getInternalJournals serves GET /api/journals, hiding 待归档 from non-editors.
func (s *Server) getInternalJournals(w http.ResponseWriter, r *http.Request) {
	buckets, err := s.store.ListJournals(r.Context())
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	info := authFrom(r.Context())
	isEditor := info != nil && info.CanEdit
	if !isEditor {
		filtered := make([]store.JournalBucket, 0, len(buckets))
		for _, b := range buckets {
			if b.Name == store.Unfiled {
				continue
			}
			filtered = append(filtered, b)
		}
		buckets = filtered
	}
	writeJSON(w, http.StatusOK, map[string]any{"journals": buckets})
}

func defaultStr(v, def string) string {
	if v == "" {
		return def
	}
	return v
}

// isTrueFlag matches allowDeleted(): only the literal true/1 enables it.
func isTrueFlag(v string) bool { return v == "true" || v == "1" }

// defaultTrue matches `!== 'false' && !== '0'`: absent means enabled.
func defaultTrue(v string) bool { return v != "false" && v != "0" }

func (s *Server) getInternalStatsOverview(w http.ResponseWriter, r *http.Request) {
	res, err := s.store.GetInternalOverviewStats(r.Context())
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) getInternalStatsItemTypes(w http.ResponseWriter, r *http.Request) {
	res, err := s.store.GetItemTypeDistribution(r.Context())
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"itemTypes": res})
}
