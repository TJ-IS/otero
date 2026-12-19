package httpapi

import (
	"fmt"
	"net/http"
	"strings"

	"github.com/TJ-IS/otero-go/internal/merkle"
	"github.com/TJ-IS/otero-go/internal/store"
)

func (s *Server) getScopes(w http.ResponseWriter, r *http.Request) {
	scopes, err := s.store.Scopes(r.Context(), "")
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	if r.URL.Query().Get("view") == "compact" {
		type edition struct {
			Code         string `json:"code"`
			Name         string `json:"name"`
			Version      string `json:"version"`
			JournalCount int    `json:"journalCount"`
		}
		summaries := make([]edition, 0, len(scopes))
		for _, scope := range scopes {
			summaries = append(summaries, edition{scope.Code, scope.Name, scope.Version, scope.JournalCount})
		}
		writeJSON(w, http.StatusOK, map[string]any{"defaultScope": "ais", "scopes": summaries})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"defaultScope": "ais", "scopes": scopes})
}

func (s *Server) resolveScope(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path := r.URL.Path
		open := strings.HasPrefix(path, "/api/open/v1/")
		if open {
			if err := validateOpenQuery(r); err != nil {
				s.writeFilterError(w, err)
				return
			}
		}
		scoped := open || path == "/api/journals" || strings.HasPrefix(path, "/api/items") || strings.HasPrefix(path, "/api/stats/") ||
			strings.HasPrefix(path, "/api/authors/") || strings.HasPrefix(path, "/api/merkle/") || strings.HasPrefix(path, "/api/collections") ||
			(strings.HasPrefix(path, "/api/attachments/") && strings.Contains(path, "/fulltext/"))
		if !scoped || path == "/api/open/v1/SKILL.md" || path == "/api/open/v1/scopes" {
			next.ServeHTTP(w, r)
			return
		}
		q := r.URL.Query()
		code := q.Get("scope")
		if len(q["scope"]) > 1 {
			if open {
				s.writeFilterError(w, store.InvalidParameter("scope", "scope must be a single value", "Choose one code from /scopes"))
				return
			}
			writeJSON(w, 400, map[string]string{"error": "scope must be a single value"})
			return
		}
		if code == "" {
			code = "ais"
		}
		editor := !open && s.isEditor(r)
		if code == "maintenance" && !editor {
			if open {
				s.writeFilterError(w, store.InvalidParameter("scope", "scope unavailable", "Choose one code from /scopes"))
				return
			}
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "scope unavailable"})
			return
		}
		scopes, err := s.store.Scopes(r.Context(), code)
		if err != nil {
			if fe, ok := err.(*store.FilterError); ok && open {
				err = store.InvalidParameter("scope", fe.Message, "Choose one code from /scopes")
			}
			if !s.writeFilterError(w, err) {
				s.writeInternal(w, err)
			}
			return
		}
		scope := scopes[0]
		scope.Editor = editor
		scope.Resources = q.Get("resources") == "1" || (open && q.Get("resources") == "true")
		w.Header().Set("Cache-Control", "private, no-store")
		next.ServeHTTP(w, r.WithContext(store.WithScope(r.Context(), scope)))
	})
}

func (s *Server) scopedTree(r *http.Request) *merkle.Tree {
	scope := store.CurrentScope(r.Context())
	key := fmt.Sprintf("%s:%s:%t", scope.Code, scope.Version, scope.Editor)
	tree, _ := s.trees.LoadOrStore(key, merkle.New())
	return tree.(*merkle.Tree)
}
