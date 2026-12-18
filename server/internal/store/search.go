package store

import (
	_ "embed"
	"strings"
)

// The Node reference implementation loads these same templates. Only SQL
// fragments and parameter positions are substituted, never input values.
//
//go:embed sql/search_hits.sql
var searchHitsSQL string

//go:embed sql/search_page.sql
var searchPageSQL string

//go:embed sql/search_snippet.sql
var searchSnippetSQL string

func stagedHits(search string, ids *SchemaIDs, p *queryParams) (hits, q string) {
	q = p.add(search)
	title := strings.Join(strings.Fields(search), " ")
	doi := NormalizeDOI(search)
	// Extra passes are only needed for different whitespace or a DOI URL.
	titleLike, doiLike := "NULL", "NULL"
	if strings.Contains(title, " ") || title != search {
		titleLike = p.add("%" + strings.ReplaceAll(title, " ", "%") + "%")
	}
	if doi != search && strings.HasPrefix(doi, "10.") && strings.Contains(doi, "/") {
		doiLike = p.add("%" + doi + "%")
	}
	hits = strings.NewReplacer(
		"/*q*/", q, "/*like*/", p.add("%"+search+"%"),
		"/*title*/", p.add(ids.Title), "/*abstract*/", p.add(ids.Abstract),
		"/*journal*/", p.add(ids.PublicationTitle), "/*doi*/", p.add(ids.DOI),
		"/*titleLike*/", titleLike, "/*normalizedTitle*/", p.add(title),
		"/*doiLike*/", doiLike, "/*normalizedDOI*/", p.add(doi),
	).Replace(searchHitsSQL)
	return hits, q
}

func (s *Store) searchJoin(search string, ids *SchemaIDs, p *queryParams) (prefix, join, q string) {
	if s.legacySearch {
		cte, join := rankSearchHitsCte(search, ids, p)
		return cte, join, ""
	}
	hits, q := stagedHits(search, ids, p)
	return "", `JOIN (` + hits + `) sh ON sh."itemID"=i."itemID"`, q
}

func stagedPage(joins, filters, q, dir, limit, offset, hydration string, snippets bool) string {
	snippet := ""
	if snippets {
		snippet = strings.ReplaceAll(searchSnippetSQL, "/*q*/", q)
	}
	return strings.NewReplacer(
		"/*joins*/", joins, "/*filters*/", filters, "/*q*/", q,
		"/*dir*/", dir, "/*limit*/", limit, "/*offset*/", offset,
		"/*hydrate*/", hydration, "/*snippet*/", snippet,
	).Replace(searchPageSQL)
}
