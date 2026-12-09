// Package httpapi exposes the read-only Open API.
package httpapi

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"github.com/TJ-IS/otero-go/internal/store"
)

// Server wires routes to the store.
type Server struct {
	store *store.Store
	log   *slog.Logger
}

// New builds the HTTP handler.
func New(st *store.Store, log *slog.Logger) http.Handler {
	s := &Server{store: st, log: log}

	r := chi.NewRouter()
	r.Use(middleware.Recoverer)
	r.Use(middleware.RealIP)
	r.Use(s.accessLog)

	// Reject non-GET on mutating API paths with the same 401 the Node
	// editorWriteGate produces, then render Express' default 404 for the rest.
	r.Route("/api/open/v1", func(r chi.Router) {
		r.Get("/journals", s.getJournals)
		r.Get("/articles", s.getArticles)
		r.Get("/articles/export", s.getArticlesExport)
		r.Get("/facets", s.getFacets)
		r.Get("/stats/overview", s.getOverviewStats)
		r.Get("/stats/timeline", s.getTimeline)
		r.Get("/items/by-doi", s.getItemByDoi)
		r.Get("/items/{key}", s.getItemByKey)
		r.Get("/items/{key}/markdown", s.getItemMarkdown)
		r.Get("/items/{key}/pdf-url", s.getItemPdfURL)
		r.Get("/items/{key}/structure", s.getItemStructure)
		r.Get("/items/{key}/export", s.getItemExport)
		r.Get("/search", s.getSearch)
		r.Get("/authors", s.getAuthors)
		r.Get("/SKILL.md", s.getSkillMarkdown)
	})
	// Agent-skills discovery documents (see wellKnownSkills.js).
	r.Get("/.well-known/agent-skills/otero-open-api/SKILL.md", s.getSkillMarkdown)
	r.Get("/.well-known/skills/otero-open-api/SKILL.md", s.getSkillMarkdown)
	r.Get("/.well-known/agent-skills/index.json", s.getAgentSkillsIndex)
	r.Get("/.well-known/skills/index.json", s.getAgentSkillsIndex)

	r.NotFound(func(w http.ResponseWriter, r *http.Request) {
		notFoundHTML(w, r.Method, r.URL.RequestURI())
	})
	r.MethodNotAllowed(func(w http.ResponseWriter, r *http.Request) {
		// Matches editorWriteGate: any non-GET to /api/* without auth is 401.
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
	})

	return r
}

func (s *Server) accessLog(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		next.ServeHTTP(w, r)
		s.log.Debug("request", "method", r.Method, "path", r.URL.Path)
	})
}

// writeJSON writes a compact JSON body, matching the Node server which uses
// express.json's default (no pretty printing, no trailing newline).
func writeJSON(w http.ResponseWriter, status int, payload any) {
	// Go escapes &, < and > to \u0026 etc. by default; JSON.stringify does not.
	// Disabling HTML escaping keeps bodies byte-identical to the Node server,
	// which the contract tests compare literally.
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(payload); err != nil {
		http.Error(w, `{"error":"internal"}`, http.StatusInternalServerError)
		return
	}
	// json.Encoder appends a newline; the Node server does not.
	body := bytes.TrimSuffix(buf.Bytes(), []byte("\n"))
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(body)
}

func (s *Server) getJournals(w http.ResponseWriter, r *http.Request) {
	buckets, err := s.store.ListJournals(r.Context())
	if err != nil {
		s.log.Error("list journals", "err", err)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
		return
	}
	// The Node response only includes the 11 basket journals; the UNFILED
	// bucket is computed but filtered out of this endpoint's payload.
	filtered := make([]store.JournalBucket, 0, len(buckets))
	for _, b := range buckets {
		if b.Name == store.Unfiled {
			continue
		}
		filtered = append(filtered, b)
	}
	writeJSON(w, http.StatusOK, map[string]any{"journals": filtered})
}
