# Otero Agent Guide

Otero is a read-only literature API for AIS Basket, UTD24 and FT50 journals. Agents should use the stable `/api/open/v1` namespace instead of internal `/api` routes.

## Discovery

- Install the live skill with `npx skills add https://ais-basket.xyz` (scheme required; a bare host is treated as a GitHub repo). Refresh with `npx skills update`.
- Fetch `/api/open/v1/SKILL.md` or `/.well-known/agent-skills/otero-open-api/SKILL.md` for the complete live endpoint reference.
- Discover current editions with `/api/open/v1/scopes`. Reuse one `scope` across all requests, including details, resources, exports and stats.
- Call `/api/open/v1/journals?scope=ais` (substitute the selected scope) before applying journal filters; journal names are exact.
- Only non-deleted, top-level items in the selected scope are visible. Journal articles require a non-empty DOI. Never attempt to access the internal `待归档` bucket.

## Recommended workflow

1. Use `/search?q=...` when a name or phrase may refer to either an article or an author.
2. Use `/articles` for metadata/full-text search and filter-only browsing.
3. Reuse the returned item `key` with `/items/{key}`, `/markdown`, `/pdf-url`, `/structure`, or `/export`.
4. Use `/facets` to discover journal, year, type, and resource-availability counts before narrowing a large result set.
5. Use `/stats/overview` and `/stats/timeline` for corpus-level questions; do not approximate these values from one result page.

## Query contract

- Pagination: `page` defaults to 1; `pageSize` defaults to 20 and is capped at 100.
- `scope` defaults to `ais`. `utd24` and `ft50` select the current edition for all years. `all` deduplicates their union with AIS and any additional active lists.
- `resources=1` adds `resources.journal`, `resources.pdf` and `resources.fullText` to article metadata.
- Shared filters: `journal`, `journals`, `year`, `yearFrom`, `yearTo`, and `type`.
- `journal` and `journals` are mutually exclusive.
- Citation export formats are `bibtex` and `ris`.
- Treat `404` from markdown or PDF endpoints as “not available,” not as proof that the metadata item is absent.

All open endpoints are GET-only. Do not send write requests or use internal administration, ingestion, extraction, calibration, or chat endpoints.
