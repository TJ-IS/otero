package httpapi

import (
	"net/http"

	"github.com/TJ-IS/otero-go/internal/store"
)

// queryMap flattens the query string taking the first value per key, which is
// what Express' req.query does for non-array params.
func queryMap(r *http.Request) map[string]string {
	q := r.URL.Query()
	out := make(map[string]string, len(q))
	for k, v := range q {
		if len(v) > 0 {
			out[k] = v[0]
		}
	}
	return out
}

func (s *Server) writeFilterError(w http.ResponseWriter, err error) bool {
	if fe, ok := err.(*store.FilterError); ok {
		writeJSON(w, fe.Status, map[string]string{"error": fe.Message})
		return true
	}
	return false
}

func (s *Server) getFacets(w http.ResponseWriter, r *http.Request) {
	f, err := store.CurrentScope(r.Context()).ParseFilters(queryMap(r))
	if err != nil {
		if s.writeFilterError(w, err) {
			return
		}
		s.writeInternal(w, err)
		return
	}
	res, err := s.store.GetOpenFacets(r.Context(), f)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) getOverviewStats(w http.ResponseWriter, r *http.Request) {
	res, err := s.store.GetOpenOverviewStats(r.Context())
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) getTimeline(w http.ResponseWriter, r *http.Request) {
	f, err := store.CurrentScope(r.Context()).ParseFilters(queryMap(r))
	if err != nil {
		if s.writeFilterError(w, err) {
			return
		}
		s.writeInternal(w, err)
		return
	}
	points, err := s.store.GetOpenTimeline(r.Context(), f)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"years": points})
}

func (s *Server) writeInternal(w http.ResponseWriter, err error) {
	s.log.Error("request failed", "err", err)
	writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
}
