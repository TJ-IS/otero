package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"

	"github.com/TJ-IS/otero-go/internal/store"
)

// The following handlers all begin by resolving the item and returning
// "item not found" when it is absent or not public. Resource-specific work
// (full text, PDF URL, structure, export) is added in Phase 2; until then the
// 404 path is exactly what the contract expects.

func (s *Server) getItemMarkdown(w http.ResponseWriter, r *http.Request) {
	if _, err := s.store.GetItemByKey(r.Context(), chiURLParam(r, "key")); err != nil {
		s.writeItemError(w, err, "item not found")
		return
	}
	// Full text lookup arrives in Phase 2.
	writeJSON(w, http.StatusNotFound, map[string]string{"error": "markdown not available"})
}

func (s *Server) getItemPdfURL(w http.ResponseWriter, r *http.Request) {
	if _, err := s.store.GetItemByKey(r.Context(), chiURLParam(r, "key")); err != nil {
		s.writeItemError(w, err, "item not found")
		return
	}
	writeJSON(w, http.StatusNotFound, map[string]string{"error": "pdf not available"})
}

func (s *Server) getItemStructure(w http.ResponseWriter, r *http.Request) {
	if _, err := s.store.GetItemByKey(r.Context(), chiURLParam(r, "key")); err != nil {
		s.writeItemError(w, err, "item not found")
		return
	}
	writeJSON(w, http.StatusNotFound, map[string]string{"error": "structure not available"})
}

func (s *Server) getItemExport(w http.ResponseWriter, r *http.Request) {
	if _, err := s.store.GetItemByKey(r.Context(), chiURLParam(r, "key")); err != nil {
		s.writeItemError(w, err, "item not found")
		return
	}
	writeJSON(w, http.StatusNotFound, map[string]string{"error": "export not available"})
}

func isBlank(s string) bool {
	for _, r := range s {
		if r != ' ' && r != '\t' && r != '\n' && r != '\r' {
			return false
		}
	}
	return true
}

func (s *Server) getAuthors(w http.ResponseWriter, r *http.Request) {
	q := queryMap(r)
	f, err := store.ParseFilters(q)
	if err != nil {
		if s.writeStoreError(w, err) {
			return
		}
		s.writeInternal(w, err)
		return
	}
	// searchOpenAuthors() rejects an empty q with 400 rather than returning
	// an empty page.
	if isBlank(f.Q) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "q is required"})
		return
	}
	res, err := s.store.SearchAuthors(r.Context(), f.Q, f, true, true)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) getSearch(w http.ResponseWriter, r *http.Request) {
	q := queryMap(r)
	needle := f_Q(q)
	if isBlank(needle) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "q is required"})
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

	articles, err := s.store.ListOpenArticles(r.Context(), store.ListItemsOptions{
		Filters:               f,
		Search:                needle,
		BasketOnly:            true,
		RequireDOIForArticles: true,
	})
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	authors, err := s.store.SearchAuthors(r.Context(), needle, f, true, true)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	// Field order is part of the contract: q, then articles, then authors.
	writeJSON(w, http.StatusOK, struct {
		Q        string             `json:"q"`
		Articles *store.ArticlePage `json:"articles"`
		Authors  *store.AuthorPage  `json:"authors"`
	}{Q: needle, Articles: articles, Authors: authors})
}

func f_Q(q map[string]string) string { return q["q"] }

// requestBaseURL reconstructs the public origin the Node server derives from
// the request (respecting X-Forwarded-Proto when behind a proxy).
func requestBaseURL(r *http.Request) string {
	scheme := "http"
	if r.TLS != nil {
		scheme = "https"
	}
	if v := r.Header.Get("X-Forwarded-Proto"); v != "" {
		scheme = v
	}
	host := r.Host
	if v := r.Header.Get("X-Forwarded-Host"); v != "" {
		host = v
	}
	return scheme + "://" + host
}

func (s *Server) getSkillMarkdown(w http.ResponseWriter, r *http.Request) {
	md := buildSkillMarkdown(requestBaseURL(r))
	w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(md))
}

const agentSkillsDiscoverySchema = "https://schemas.agentskills.io/discovery/0.2.0/schema.json"

const (
	oteroOpenAPISkillName        = "otero-open-api"
	oteroOpenAPISkillDescription = "Read-only access to the Otero AIS Senior Scholars' Basket literature library via HTTP APIs. Use when searching papers or authors, resolving DOI or item keys, fetching structured full text, exporting citations, or querying corpus statistics."
)

// getAgentSkillsIndex serves the skill discovery document.
func (s *Server) getAgentSkillsIndex(w http.ResponseWriter, r *http.Request) {
	md := buildSkillMarkdown(requestBaseURL(r))
	sum := sha256.Sum256([]byte(md))

	type skill struct {
		Name        string `json:"name"`
		Type        string `json:"type"`
		Description string `json:"description"`
		URL         string `json:"url"`
		Digest      string `json:"digest"`
	}
	type index struct {
		Schema string  `json:"$schema"`
		Skills []skill `json:"skills"`
	}

	writeJSON(w, http.StatusOK, index{
		Schema: agentSkillsDiscoverySchema,
		Skills: []skill{{
			Name:        oteroOpenAPISkillName,
			Type:        "skill-md",
			Description: oteroOpenAPISkillDescription,
			URL:         oteroOpenAPISkillName + "/SKILL.md",
			Digest:      "sha256:" + hex.EncodeToString(sum[:]),
		}},
	})
}
