package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
)

func (s *Server) enqueueFullTextBatch(w http.ResponseWriter, r *http.Request) {
	if s.fullText == nil {
		s.writeInternal(w, errors.New("fulltext service unavailable"))
		return
	}
	var body struct {
		Keys []string `json:"keys"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || len(body.Keys) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "keys required"})
		return
	}
	summary, err := s.fullText.EnqueueBatch(r.Context(), body.Keys)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Results []any `json:"results"`
		Summary any   `json:"summary"`
	}{Results: []any{}, Summary: summary})
}

func (s *Server) retryFailedFullText(w http.ResponseWriter, r *http.Request) {
	if s.fullText == nil {
		s.writeInternal(w, errors.New("fulltext service unavailable"))
		return
	}
	summary, err := s.fullText.RetryFailed(r.Context())
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Summary any `json:"summary"`
	}{summary})
}

func (s *Server) parseInternalFullText(w http.ResponseWriter, r *http.Request) {
	item, ok := s.loadFullTextVisibleItem(w, r)
	if !ok {
		return
	}
	if s.fullText == nil {
		s.writeInternal(w, errors.New("fulltext service unavailable"))
		return
	}
	force := r.URL.Query().Get("force") == "true" || r.URL.Query().Get("force") == "1"
	result, err := s.fullText.ParseItem(r.Context(), item.Key, force)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) deleteInternalFullText(w http.ResponseWriter, r *http.Request) {
	item, ok := s.loadFullTextVisibleItem(w, r)
	if !ok {
		return
	}
	if s.fullText == nil {
		s.writeInternal(w, errors.New("fulltext service unavailable"))
		return
	}
	deleted, err := s.fullText.Delete(r.Context(), item.Key)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Deleted bool `json:"deleted"`
	}{deleted})
}
