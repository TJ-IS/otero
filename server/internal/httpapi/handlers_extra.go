package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/TJ-IS/otero-go/internal/store"
)

func (s *Server) getItemExport(w http.ResponseWriter, r *http.Request) {
	item, err := s.store.GetItemByKey(r.Context(), chiURLParam(r, "key"))
	if err != nil {
		s.writeItemError(w, err, "item not found")
		return
	}
	var contentType, content string
	switch strings.ToLower(r.URL.Query().Get("format")) {
	case "", "bibtex":
		contentType, content = "application/x-bibtex", store.ToBibtex(*item)
	case "ris":
		contentType, content = "application/x-research-info-systems", store.ToRis(*item)
	default:
		s.writeFilterError(w, store.InvalidParameter("format", "format must be bibtex or ris", "Use format=bibtex or format=ris"))
		return
	}
	w.Header().Set("Content-Type", contentType+"; charset=utf-8")
	_, _ = w.Write([]byte(content))
}

func (s *Server) getAuthorItems(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(chiURLParam(r, "id"))
	if err != nil {
		s.writeFilterError(w, store.InvalidParameter("id", "invalid author id", "Use the numeric id from /authors"))
		return
	}
	filters, err := store.CurrentScope(r.Context()).ParseFilters(queryMap(r))
	if err != nil {
		if !s.writeFilterError(w, err) {
			s.writeInternal(w, err)
		}
		return
	}
	page, err := s.store.ListAuthorItems(r.Context(), id, filters)
	if err != nil {
		s.writeItemError(w, err, "author not found")
		return
	}
	if filters.Compact {
		writeJSON(w, http.StatusOK, struct {
			ID   int    `json:"id"`
			Name string `json:"name"`
			compactPage
		}{page.ID, page.Name, summarizePage(&page.ArticlePage)})
		return
	}
	writeJSON(w, http.StatusOK, page)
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
	f, err := store.CurrentScope(r.Context()).ParseFilters(q)
	if err != nil {
		if s.writeFilterError(w, err) {
			return
		}
		s.writeInternal(w, err)
		return
	}
	// searchOpenAuthors() rejects an empty q with 400 rather than returning
	// an empty page.
	if isBlank(f.Q) {
		s.writeFilterError(w, store.InvalidParameter("q", "q is required", "Supply a non-empty search term"))
		return
	}
	res, err := s.store.SearchAuthors(r.Context(), f.Q, f, true)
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
		s.writeFilterError(w, store.InvalidParameter("q", "q is required", "Supply a non-empty search term"))
		return
	}

	f, err := store.CurrentScope(r.Context()).ParseFilters(q)
	if err != nil {
		if s.writeFilterError(w, err) {
			return
		}
		s.writeInternal(w, err)
		return
	}

	articles, err := s.store.ListOpenArticles(r.Context(), store.ListItemsOptions{
		Filters: f,
		Search:  needle,

		RequireDOIForArticles: true,
	})
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	authors, err := s.store.SearchAuthors(r.Context(), needle, f, true)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	// Field order is part of the contract: q, then articles, then authors.
	writeJSON(w, http.StatusOK, struct {
		Q        string            `json:"q"`
		Articles any               `json:"articles"`
		Authors  *store.AuthorPage `json:"authors"`
	}{Q: needle, Articles: presentArticles(articles, f.Compact), Authors: authors})
}

func f_Q(q map[string]string) string { return q["q"] }

// The web proxy appends its own hop to the headers set by the public proxy.
func firstForwarded(value string) string {
	first, _, _ := strings.Cut(value, ",")
	return strings.TrimSpace(first)
}

func requestBaseURL(r *http.Request) string {
	scheme := strings.ToLower(firstForwarded(r.Header.Get("X-Forwarded-Proto")))
	if scheme != "http" && scheme != "https" {
		scheme = "http"
		if r.TLS != nil {
			scheme = "https"
		}
	}
	host := r.Host
	forwarded := firstForwarded(r.Header.Get("X-Forwarded-Host"))
	if forwarded != "" {
		origin, err := url.Parse(scheme + "://" + forwarded)
		if err == nil && origin.Host == forwarded && origin.Hostname() != "" {
			host = origin.Host
		}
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
