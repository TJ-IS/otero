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

//go:embed sql/legacy_sources.sql
var legacySourcesSQL string

//go:embed sql/search_preview.sql
var searchPreviewSQL string

//go:embed sql/topic_metadata.sql
var topicMetadataSQL string

//go:embed sql/topic_fulltext.sql
var topicFulltextSQL string

func textQuery(q string, f Filters) string {
	if f.Match == "phrase" {
		return "phraseto_tsquery('simple', " + q + ")"
	}
	return "plainto_tsquery('simple', " + q + ")"
}

func stagedHits(search string, ids *SchemaIDs, p *queryParams, f Filters) (hits, q string) {
	q = p.add(search)
	if f.SearchIn == "fullText" {
		return strings.ReplaceAll(topicFulltextSQL, "/*query*/", textQuery(q, f)), q
	}
	if f.SearchIn == "titleAbstract" {
		phrase := "false"
		if f.Match == "phrase" {
			phrase = "true"
		}
		return strings.NewReplacer(
			"/*query*/", textQuery(q, f), "/*phrase*/", phrase, "/*q*/", q,
			"/*title*/", p.add(ids.Title), "/*abstract*/", p.add(ids.Abstract),
		).Replace(topicMetadataSQL), q
	}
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

func (s *Store) searchJoin(search string, ids *SchemaIDs, p *queryParams, f Filters) (prefix, join, q string) {
	if s.legacySearch && f.SearchIn == "" {
		cte, join := rankSearchHitsCte(search, ids, p)
		return cte, join, ""
	}
	hits, q := stagedHits(search, ids, p, f)
	return "", `JOIN (` + hits + `) sh ON sh."itemID"=i."itemID"`, q
}

func compactPreview(q string, f Filters) string {
	literal := "NULL"
	if f.SearchIn == "" {
		literal = q
	}
	return strings.NewReplacer("/*literal*/", literal, "/*query*/", textQuery(q, f)).Replace(searchPreviewSQL)
}

func stagedPage(joins, filters, q, dir, limit, offset, hydration string, snippets bool, f Filters) string {
	snippet, sources := "", ""
	query := textQuery(q, f)
	if snippets {
		if f.Compact {
			sources = ", sh.sources"
			snippet = compactPreview(q, f)
		} else {
			snippet = strings.ReplaceAll(searchSnippetSQL, "/*query*/", query)
		}
	}
	return strings.NewReplacer(
		"/*query*/", query, "/*sources*/", sources, "/*joins*/", joins, "/*filters*/", filters, "/*q*/", q,
		"/*dir*/", dir, "/*limit*/", limit, "/*offset*/", offset,
		"/*hydrate*/", hydration, "/*snippet*/", snippet,
	).Replace(searchPageSQL)
}
