package httpapi

import (
	"errors"
	"fmt"
	"html"
	"net/http"

	"github.com/TJ-IS/otero-go/internal/store"
)

// notFoundHTML mirrors Express' default 404 page, which the Node server emits
// for unmatched routes ("Cannot GET /path").
func notFoundHTML(w http.ResponseWriter, method, path string) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(http.StatusNotFound)
	fmt.Fprintf(w, `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Error</title>
</head>
<body>
<pre>Cannot %s %s</pre>
</body>
</html>
`, html.EscapeString(method), html.EscapeString(path))
}

// writeItemError maps store errors to the Node API's status/message pairs.
func (s *Server) writeItemError(w http.ResponseWriter, err error, notFoundMsg string) {
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": notFoundMsg})
		return
	}
	s.writeInternal(w, err)
}

// writeStoreError handles both 400-class filter errors and 404s.
func (s *Server) writeStoreError(w http.ResponseWriter, err error) bool {
	if fe, ok := err.(*store.FilterError); ok {
		writeJSON(w, fe.Status, map[string]string{"error": fe.Message})
		return true
	}
	return false
}
