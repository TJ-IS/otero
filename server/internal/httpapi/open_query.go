package httpapi

import (
	"net/http"
	"slices"
	"strings"
	"unicode"

	"github.com/TJ-IS/otero-go/internal/store"
)

var structureParts = []string{"outline", "publisherStamp", "figures", "tables", "equations", "charts", "references", "footnotes"}

// Check query options before hitting the catalog or the statistics cache.
func validateOpenQuery(r *http.Request) *store.FilterError {
	path := strings.TrimPrefix(r.URL.Path, "/api/open/v1/")
	q := r.URL.Query()
	for _, key := range []string{"q", "year", "yearFrom", "yearTo", "searchIn", "match", "view", "parts", "resources", "hasPdf", "hasFullText", "yearStatus"} {
		if len(q[key]) > 1 {
			return store.InvalidParameter(key, key+" must be a single value", "Pass "+key+" once")
		}
	}
	topic := path == "articles" || path == "articles/export" || path == "facets" || path == "stats/timeline"
	if q.Has("searchIn") || q.Has("match") {
		if !topic || !slices.Contains([]string{"titleAbstract", "fullText"}, q.Get("searchIn")) {
			return store.InvalidParameter("searchIn", "invalid searchIn", "Use searchIn=titleAbstract or fullText on articles, articles/export, facets or stats/timeline")
		}
		if q.Has("match") && q.Get("match") != "all" && q.Get("match") != "phrase" {
			return store.InvalidParameter("match", "invalid match", "Use match=all or phrase")
		}
		if strings.IndexFunc(q.Get("q"), func(c rune) bool { return unicode.IsLetter(c) || unicode.IsNumber(c) }) < 0 {
			return store.InvalidParameter("q", "q is required", "Supply search terms with searchIn")
		}
	}
	authorItems := strings.HasPrefix(path, "authors/") && strings.HasSuffix(path, "/items")
	if q.Has("view") && (q.Get("view") != "compact" || !(path == "scopes" || path == "articles" || path == "search" || authorItems)) {
		return store.InvalidParameter("view", "invalid view", "Use view=compact on scopes, articles, search or author items")
	}
	if q.Has("parts") {
		for _, part := range strings.Split(q.Get("parts"), ",") {
			if !strings.HasPrefix(path, "items/") || !strings.HasSuffix(path, "/structure") || !slices.Contains(structureParts, strings.TrimSpace(part)) {
				return store.InvalidParameter("parts", "invalid parts", "On structure select from "+strings.Join(structureParts, ","))
			}
		}
	}
	for _, key := range []string{"hasPdf", "hasFullText", "resources"} {
		if q.Has(key) && !slices.Contains([]string{"1", "0", "true", "false"}, q.Get(key)) {
			return store.InvalidParameter(key, "invalid "+key, "Use 1 or 0")
		}
	}
	if q.Has("yearStatus") && q.Get("yearStatus") != "missing" && q.Get("yearStatus") != "invalid" {
		return store.InvalidParameter("yearStatus", "invalid yearStatus", "Use missing or invalid")
	}
	return nil
}
