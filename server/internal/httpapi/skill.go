package httpapi

import "strings"

// skillMarkdownTemplate is the SKILL.md body with __BASE_URL__ placeholders.
//
// Kept as a literal rather than a runtime-generated document because the Node
// implementation emits a fixed template; the only variable part is the base
// URL. Captured from buildSkillMarkdown({baseUrl:'__BASE_URL__'}).
var skillMarkdownTemplate = "---\n" +
	"name: otero-open-api\n" +
	"description: Read-only access to the Otero literature library across AIS Basket, UTD24 and FT50 via HTTP APIs. Use when searching papers or authors, resolving DOI or item keys, fetching structured full text, exporting citations, or querying corpus statistics.\n" +
	"---\n" +
	"\n" +
	"# Otero Open API\n" +
	"\n" +
	"Read-only HTTP API for the Otero literature corpus.\n" +
	"\n" +
	"## When to use\n" +
	"\n" +
	"- Search papers by keyword (title, abstract, DOI, authors, full text)\n" +
	"- Search authors by name\n" +
	"- List an author's papers\n" +
	"- Discover journal lists and filter by journal or year range\n" +
	"- Resolve a DOI to metadata, MinerU markdown, or a PDF download URL\n" +
	"- Follow an item key to metadata, structured full text, BibTeX, or RIS\n" +
	"- Query facets, corpus coverage, and the publication timeline\n" +
	"\n" +
	"## Base URL\n" +
	"\n" +
	"`__BASE_URL__/api/open/v1`\n" +
	"\n" +
	"All endpoints are **GET** and **read-only**. Do not attempt POST/PATCH/DELETE against this namespace.\n" +
	"\n" +
	"## Visibility\n" +
	"\n" +
	"- Call `/scopes` to discover active editions. Use the same `scope` on all data requests, including key, DOI, author, resource, export and statistics requests.\n" +
	"- `scope=ais` is the default. Other choices include `utd24`, `ft50` and `all` (the deduplicated union of current lists). Membership applies to every publication year.\n" +
	"- Only non-deleted top-level items in that scope are public. Journal articles require a non-blank DOI.\n" +
	"- Use `resources=1` on metadata requests to include `item.resources` with canonical `journal`, `pdf` and `fullText` availability. Metadata and citations can be available without a PDF.\n" +
	"- The internal \"待归档\" (unfiled) bucket is never exposed\n" +
	"\n" +
	"## Pagination\n" +
	"\n" +
	"- `page` (default 1)\n" +
	"- `pageSize` (default 20, max 100)\n" +
	"- List responses: `{ items, total, page, pageSize, totalPages }`\n" +
	"\n" +
	"## Shared filters\n" +
	"\n" +
	"Use on `/articles`, `/authors`, `/authors/:id/items`, `/search`, `/facets`, and `/stats/timeline`:\n" +
	"\n" +
	"| Param | Description |\n" +
	"|-------|-------------|\n" +
	"| `journal` | Exact journal name returned by /journals for this scope |\n" +
	"| `journals` | Comma-separated journal names (mutually exclusive with `journal`) |\n" +
	"| `year` | Exact publication year |\n" +
	"| `yearFrom` / `yearTo` | Inclusive year range |\n" +
	"| `type` | Item type, e.g. `journalArticle` |\n" +
	"\n" +
	"## Endpoints\n" +
	"\n" +
	"### Journal lists\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/scopes`\n" +
	"\n" +
	"Returns `defaultScope` and `scopes` with code, name, version, journalCount and journals.\n" +
	"\n" +
	"### Journals\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/journals?scope=ais`\n" +
	"\n" +
	"### Search articles\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/articles?q=blockchain&yearFrom=2018&yearTo=2022&journal=MIS%20Quarterly&page=1&pageSize=20`\n" +
	"\n" +
	"`q` is optional (filter-only browsing is allowed).\n" +
	"\n" +
	"### Export filtered articles\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/articles/export?q=platform&format=bibtex`\n" +
	"\n" +
	"`format` is `bibtex` (default) or `ris`.\n" +
	"\n" +
	"### Facets\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/facets?q=platform&yearFrom=2020`\n" +
	"\n" +
	"Returns journal, year, item-type, DOI, PDF, and markdown availability counts for the filtered result set.\n" +
	"\n" +
	"### Search authors\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/authors?q=Smith&page=1&pageSize=20`\n" +
	"\n" +
	"`q` is required.\n" +
	"\n" +
	"### Author items\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/authors/{id}/items?page=1&pageSize=20`\n" +
	"\n" +
	"### Unified search\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/search?q=platform&page=1&pageSize=10`\n" +
	"\n" +
	"Returns `{ q, articles, authors }` (each bucket paginated).\n" +
	"\n" +
	"### By DOI\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/items/by-doi?doi=10.1234/example`\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/items/by-doi/markdown?doi=10.1234/example`\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/items/by-doi/pdf-url?doi=10.1234/example`\n" +
	"\n" +
	"DOI may include an `https://doi.org/` prefix. `pdf-url` returns a short-lived signed URL (`expiresAt`, typically 10 minutes). Fetch `pdf-url` immediately before downloading; do not cache the file URL.\n" +
	"\n" +
	"### By item key\n" +
	"\n" +
	"Use the `key` returned by article and search results:\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/items/{key}`\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/items/{key}/markdown`\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/items/{key}/pdf-url`\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/items/{key}/structure`\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/items/{key}/export?format=bibtex`\n" +
	"\n" +
	"The structure response can include outline, figures, tables, equations, charts, references, footnotes, and publisher stamp.\n" +
	"\n" +
	"### Statistics\n" +
	"\n" +
	"For `/articles`, use `hasPdf` and `hasFullText` independently with `1` or `0`. Use `yearStatus=missing` for absent dates and `yearStatus=invalid` for unusable dates. The overview returns `resourceCounts` with `both`, `pdfOnly`, `fullTextOnly` and `neither`. The timeline and facets report `missingYear` and `invalidYear` separately.\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/stats/overview`\n" +
	"\n" +
	"`GET __BASE_URL__/api/open/v1/stats/timeline?journal=MIS%20Quarterly`\n" +
	"\n" +
	"## Errors\n" +
	"\n" +
	"- `400` invalid parameters\n" +
	"- `404` not found / markdown or PDF unavailable\n" +
	"\n" +
	"## Agent tips\n" +
	"\n" +
	"1. Call `/journals?scope=...` first if you need exact journal names for filters.\n" +
	"2. Prefer `/search` when the user query could match either papers or people.\n" +
	"3. When a search result already provides `key`, prefer key-based endpoints and avoid resolving the DOI again.\n" +
	"4. Fetch `/items/{key}/structure` when only references, tables, figures, or the outline are needed.\n" +
	"\n"

// buildSkillMarkdown renders SKILL.md for the given base URL, matching
// buildSkillMarkdown() byte-for-byte.
func buildSkillMarkdown(baseURL string) string {
	md := strings.ReplaceAll(skillMarkdownTemplate, "__BASE_URL__", baseURL)
	// The template is built from line literals, each ending in \n; drop the
	// one extra newline so the body matches Node's template literal exactly.
	return strings.TrimSuffix(md, "\n")
}
