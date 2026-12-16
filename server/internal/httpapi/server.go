// Package httpapi exposes the read-only Open API.
package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"github.com/TJ-IS/otero-go/internal/auth"
	"github.com/TJ-IS/otero-go/internal/config"
	"github.com/TJ-IS/otero-go/internal/fulltext"
	"github.com/TJ-IS/otero-go/internal/llm"
	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
)

// Server wires routes to the store.
type Server struct {
	store           *store.Store
	log             *slog.Logger
	objects         storage.Store
	content         fulltext.Reader
	pdfs            *storage.Cache
	tokens          *auth.TokenService
	nonces          *auth.NonceStore
	pdfSigner       *auth.PDFSigner
	editorWhitelist []string
	trees           sync.Map
	stats           statsCache[statsKey, []byte]
	doiStats        statsCache[statsKey, *store.DoiReport]
	fullText        *fulltext.Service
	llm             *llm.Client
	llmCfg          config.LLMConfig
	chatCfg         config.ChatConfig
	databaseURL     string
	storageAdmin    AdminStorageConfig
	startedAt       time.Time

	reconcileMu       sync.Mutex
	reconcileCache    *adminReconcileCacheEntry
	reconcileInFlight *adminReconcileCall

	adminReconcileRunner func(context.Context) (any, error)
}

// Options carries the runtime configuration the HTTP layer needs.
type Options struct {
	AuthSecret       string
	AuthTTLSec       int64
	NonceTTLSec      int64
	PDFSigningSecret string
	PDFURLTTLSec     int64
	EditorWhitelist  []string
	Objects          storage.Store
	Images, PDFs     *storage.Cache
	FullText         *fulltext.Service
	LLM              config.LLMConfig
	Chat             config.ChatConfig
	DatabaseURL      string
	StorageAdmin     AdminStorageConfig
}

// New builds the HTTP handler.
func New(st *store.Store, log *slog.Logger, opts Options) http.Handler {
	pdfSecret := opts.PDFSigningSecret
	if pdfSecret == "" {
		// Matches pdfSecret(): fall back to the auth secret.
		pdfSecret = opts.AuthSecret
	}
	s := &Server{
		store:           st,
		log:             log,
		objects:         opts.Objects,
		content:         fulltext.Reader{DB: st, Objects: opts.Objects, Images: opts.Images},
		pdfs:            opts.PDFs,
		tokens:          auth.NewTokenService(opts.AuthSecret, opts.AuthTTLSec),
		nonces:          auth.NewNonceStore(opts.NonceTTLSec),
		pdfSigner:       auth.NewPDFSigner(pdfSecret, opts.PDFURLTTLSec),
		editorWhitelist: opts.EditorWhitelist,
		fullText:        opts.FullText,
		llm:             llm.New(opts.LLM.BaseURL, opts.LLM.APIKey, opts.LLM.Model, opts.LLM.Timeout),
		llmCfg:          opts.LLM,
		chatCfg:         opts.Chat,
		databaseURL:     opts.DatabaseURL,
		storageAdmin:    opts.StorageAdmin,
		startedAt:       time.Now(),
	}
	r := chi.NewRouter()
	r.Use(middleware.Recoverer)
	r.Use(middleware.RealIP)
	r.Use(s.accessLog)
	// optionalAuth never rejects; it only attaches an identity when a valid
	// Bearer token is present, matching the Node middleware order.
	r.Use(s.optionalAuth)
	r.Use(s.editorWriteGate)
	r.Use(s.activityLog)
	r.Use(s.resolveScope)
	r.Use(s.serveStatistics)
	r.Get("/health", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": "0.1.0"})
	})

	r.Get("/api/attachments/{key}/file", s.getAttachmentFile)
	r.Get("/api/attachments/{key}/fulltext/*", s.getFullTextAsset)
	r.Route("/api/auth", func(r chi.Router) {
		r.Get("/nonce", s.getNonce)
		r.Post("/verify", s.postVerify)
		r.Get("/me", s.getMe)
	})
	r.Get("/api/journals", s.getInternalJournals)
	s.registerWorkbenchRoutes(r)
	s.registerAdminRoutes(r)

	r.Route("/api/open/v1", func(r chi.Router) {
		r.Get("/scopes", s.getScopes)
		r.Get("/journals", s.getJournals)
		r.Get("/journals/missing-pdf-dois", s.getJournalMissingPDFDOIs)
		r.Get("/articles", s.getArticles)
		r.Get("/articles/export", s.getArticlesExport)
		r.Get("/facets", s.getFacets)
		r.Get("/stats/overview", s.getOverviewStats)
		r.Get("/stats/timeline", s.getTimeline)
		r.Get("/items/by-doi", s.getItemByDoi)
		r.Get("/items/{key}", s.getItemByKey)
		r.Get("/items/by-doi/markdown", s.getItemMarkdownByDoi)
		r.Get("/items/by-doi/pdf-url", s.getItemPDFURLByDoi)
		r.Get("/items/{key}/markdown", s.getItemMarkdownByKey)
		r.Get("/items/{key}/pdf-url", s.getItemPDFURLByKey)
		r.Get("/items/{key}/structure", s.getItemStructure)
		r.Get("/items/{key}/export", s.getItemExport)
		r.Get("/search", s.getSearch)
		r.Get("/authors", s.getAuthors)
		r.Get("/authors/{id}/items", s.getAuthorItems)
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
	writeJSON(w, http.StatusOK, map[string]any{"journals": buckets})
}
