package httpapi

import (
	"math"
	"net/http"
	"time"

	"github.com/TJ-IS/otero-go/internal/store"
)

func (s *Server) getPublicationYears(w http.ResponseWriter, r *http.Request) {
	years, err := s.store.GetPublicationYearHistogram(r.Context())
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, years)
}

func (s *Server) getStatsJournals(w http.ResponseWriter, r *http.Request) {
	journals, err := s.store.GetJournalBreakdown(r.Context())
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	if !s.isEditor(r) {
		filtered := journals[:0]
		for _, journal := range journals {
			if journal.Name != store.Unfiled {
				filtered = append(filtered, journal)
			}
		}
		journals = filtered
	}
	writeJSON(w, http.StatusOK, struct {
		Journals []store.JournalYears `json:"journals"`
	}{journals})
}

func (s *Server) getStatsFullText(w http.ResponseWriter, r *http.Request) {
	counts, err := s.store.GetFullTextStatusCounts(r.Context())
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Counts map[string]int `json:"counts"`
	}{counts})
}

func (s *Server) getStatsIngestion(w http.ResponseWriter, r *http.Request) {
	activity, err := s.store.GetIngestionActivity(r.Context())
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Activity []store.IngestionActivity `json:"activity"`
	}{activity})
}

func (s *Server) getDoiCoverage(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	scope := store.CurrentScope(r.Context())
	version := scope.TargetVersion()
	if version == "" {
		writeJSON(w, 200, map[string]bool{"configured": false})
		return
	}
	key := statsKey{query: version, edition: scope.Code + ":" + scope.Version, editor: scope.Editor, revision: s.store.StatsRevision()}
	entry := s.doiStats.get(r.Context(), key, 8, query.Get("refresh") == "1", func(time.Time) (*store.DoiReport, bool) {
		report, err := s.store.GetDoiReport(r.Context())
		if err != nil {
			s.writeInternal(w, err)
			return nil, false
		}
		return report, report.Cacheable()
	})
	if entry == nil || entry.value == nil {
		return
	}
	report := entry.value
	w.Header().Set("X-Stats-Generated-At", entry.generated.Format(time.RFC3339Nano))
	switch r.URL.Path {
	case "/api/stats/doi-coverage/breakdown":
		writeJSON(w, http.StatusOK, report.Breakdown)
	case "/api/stats/doi-coverage/missing":
		var offset, size int
		if query.Has("pageSize") {
			size = clampQueryInt(query.Get("pageSize"), 100, 1, 200)
			offset = (clampQueryInt(query.Get("page"), 1, 1, math.MaxInt32) - 1) * size
		}
		writeJSON(w, http.StatusOK, report.Missing(query.Get("journal"), query.Get("year"), query.Get("q"), offset, size))
	default:
		writeJSON(w, http.StatusOK, report.Coverage)
	}
}
