package httpapi

import (
	"net/http"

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
