import { createHash } from 'node:crypto';
import { Items, Item } from '../models/Item.js';
import {
  listJournals,
  findItemByDoi,
  findPdfAttachmentByItemId,
} from '../repositories/itemRepo.js';
import { searchAuthors, listAuthorItems } from '../repositories/authorRepo.js';
import { getFullText } from './fulltextService.js';
import { getFullTextStructure } from './fulltextService.js';
import { toBibtex, toRis, toBibtexBatch, toRisBatch } from './exportService.js';
import {
  getJournalMissingPdfDois,
  getOpenFacets,
  getOpenOverviewStats,
  getOpenTimeline,
} from '../repositories/openApiRepo.js';
import { journalNames, loadResources } from '../catalog/scope.js';
import { UNFILED } from './journalWhitelist.js';
import { isBasketVisibleItem } from './itemVisibility.js';
import { normalizeDoi } from '../utils/doi.js';
import { signPdfAccess } from './pdfAccess.js';

export const OTERO_OPEN_API_SKILL_NAME = 'otero-open-api';
export const OTERO_OPEN_API_SKILL_DESCRIPTION =
  'Read-only access to the Otero literature library across AIS Basket, UTD24 and FT50 via HTTP APIs. Use when searching papers or authors, resolving DOI or item keys, fetching structured full text, exporting citations, or querying corpus statistics.';
export const AGENT_SKILLS_DISCOVERY_SCHEMA =
  'https://schemas.agentskills.io/discovery/0.2.0/schema.json';

export class OpenApiError extends Error {
  constructor(status, message, extra = null) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function parsePositiveInt(value, fallback) {
  if (value == null || value === '') return fallback;
  const n = parseInt(value, 10);
  return Number.isInteger(n) ? n : NaN;
}

/**
 * Parse shared open-API filter query params.
 * @throws {OpenApiError}
 */
export function parseOpenFilters(query = {}) {
  const hasJournal = query.journal != null && String(query.journal).trim() !== '';
  const hasJournals = query.journals != null && String(query.journals).trim() !== '';
  if (hasJournal && hasJournals) {
    throw new OpenApiError(400, 'use either journal or journals, not both');
  }

  let journal = null;
  let journals = null;

  if (hasJournal) {
    journal = String(query.journal).trim();
    if (journal === UNFILED) {
      throw new OpenApiError(400, 'journal "待归档" is not available on the open API');
    }
    if (!journalNames().includes(journal)) {
      throw new OpenApiError(400, `unknown journal: ${journal}`);
    }
  } else if (hasJournals) {
    // Match exact titles before splitting on commas inside journal names.
    const names = [...journalNames()].sort((a, b) => b.length - a.length);
    let rest = String(query.journals)
      .trim()
      .replace(/^[,\s]+/, '');
    journals = [];
    while (rest) {
      const match = names.find(
        (name) => rest.startsWith(name) && /^\s*(,|$)/.test(rest.slice(name.length)),
      );
      if (!match) throw new OpenApiError(400, `unknown journal: ${rest.split(',')[0].trim()}`);
      journals.push(match);
      rest = rest.slice(match.length).replace(/^[,\s]+/, '');
    }
    if (!journals.length)
      throw new OpenApiError(400, 'journals must list at least one journal name');
  }

  const year = query.year != null && query.year !== '' ? parsePositiveInt(query.year) : null;
  let yearFrom =
    query.yearFrom != null && query.yearFrom !== '' ? parsePositiveInt(query.yearFrom) : null;
  let yearTo = query.yearTo != null && query.yearTo !== '' ? parsePositiveInt(query.yearTo) : null;

  if (year != null && Number.isNaN(year)) throw new OpenApiError(400, 'invalid year');
  if (yearFrom != null && Number.isNaN(yearFrom)) throw new OpenApiError(400, 'invalid yearFrom');
  if (yearTo != null && Number.isNaN(yearTo)) throw new OpenApiError(400, 'invalid yearTo');

  // Intersect explicit year into the from/to window.
  if (year != null) {
    yearFrom = yearFrom == null ? year : Math.max(yearFrom, year);
    yearTo = yearTo == null ? year : Math.min(yearTo, year);
  }

  if (yearFrom != null && yearTo != null && yearFrom > yearTo) {
    throw new OpenApiError(400, 'yearFrom cannot be greater than yearTo');
  }

  const type = query.type ? String(query.type).trim() : null;
  const page = Math.max(1, parsePositiveInt(query.page, 1) || 1);
  const pageSize = Math.min(100, Math.max(1, parsePositiveInt(query.pageSize, 20) || 20));

  return {
    journal,
    journals,
    yearFrom: yearFrom ?? undefined,
    yearTo: yearTo ?? undefined,
    type: type || undefined,
    page,
    pageSize,
    hasPdf: query.hasPdf,
    hasFullText: query.hasFullText,
    yearStatus: query.yearStatus,
    basketOnly: true,
    requireDoiForArticles: true,
  };
}

export async function listOpenJournals() {
  const journals = await listJournals();
  return { journals: journals.filter((j) => j.name !== UNFILED) };
}

export function listOpenMissingPdfDois({ journal, journals }) {
  if (typeof journal !== 'string' || !journal.trim() || journals != null) {
    throw new OpenApiError(400, 'a single journal is required');
  }
  const filters = parseOpenFilters({ journal });
  return getJournalMissingPdfDois(filters.journal);
}

function toArticlePage(result) {
  return {
    items: result.items.map((it) => it.toJSON()),
    total: result.total,
    page: result.page,
    pageSize: result.pageSize,
    totalPages: result.totalPages,
  };
}

export async function searchOpenArticles({ q, ...filters }) {
  const search = q != null && String(q).trim() ? String(q).trim() : undefined;
  const result = await Items.list({
    search,
    hasPdf: filters.hasPdf,
    hasFullText: filters.hasFullText,
    yearStatus: filters.yearStatus,
    type: filters.type,
    journal: filters.journal,
    journals: filters.journals,
    yearFrom: filters.yearFrom,
    yearTo: filters.yearTo,
    basketOnly: true,
    requireDoiForArticles: true,
    includeDeleted: false,
    page: filters.page,
    pageSize: filters.pageSize,
    sortField: search ? 'dateModified' : 'date',
    sortDir: 'desc',
  });
  await loadResources(result.items);
  return toArticlePage(result);
}

export async function searchOpenAuthors({ q, ...filters }) {
  const needle = q != null ? String(q).trim() : '';
  if (!needle) throw new OpenApiError(400, 'q is required');
  return searchAuthors({
    q: needle,
    page: filters.page,
    pageSize: filters.pageSize,
    journal: filters.journal,
    journals: filters.journals,
    yearFrom: filters.yearFrom,
    yearTo: filters.yearTo,
    type: filters.type,
    basketOnly: true,
    requireDoiForArticles: true,
  });
}

export async function getOpenAuthorItems(creatorId, filters) {
  const detail = await listAuthorItems({
    creatorId,
    page: filters.page,
    pageSize: filters.pageSize,
    journal: filters.journal,
    journals: filters.journals,
    yearFrom: filters.yearFrom,
    yearTo: filters.yearTo,
    type: filters.type,
    basketOnly: true,
    requireDoiForArticles: true,
  });
  if (!detail) throw new OpenApiError(404, 'author not found');
  const loaded = await Items.loadByIds(detail.itemIds);
  await loadResources(loaded.filter(Boolean));
  const items = loaded.filter(Boolean).map((it) => it.toJSON());

  return {
    id: detail.id,
    name: detail.name,
    items,
    total: detail.total,
    page: detail.page,
    pageSize: detail.pageSize,
    totalPages: detail.totalPages,
  };
}

export async function unifiedOpenSearch({ q, ...filters }) {
  const needle = q != null ? String(q).trim() : '';
  if (!needle) throw new OpenApiError(400, 'q is required');
  const [articles, authors] = await Promise.all([
    searchOpenArticles({ q: needle, ...filters }),
    searchOpenAuthors({ q: needle, ...filters }),
  ]);
  return { q: needle, articles, authors };
}

async function loadItemByDoiOrThrow(doiRaw) {
  const doi = normalizeDoi(doiRaw);
  if (!doi) throw new OpenApiError(400, 'doi is required');
  const row = await findItemByDoi(doi);
  if (!row) throw new OpenApiError(404, 'item not found for doi');
  const item = await Item.loadById(row.itemID);
  if (!isBasketVisibleItem(item)) throw new OpenApiError(404, 'item not found for doi');
  return { doi, item };
}

async function loadItemByKeyOrThrow(keyRaw) {
  const key = keyRaw == null ? '' : String(keyRaw).trim();
  if (!key) throw new OpenApiError(400, 'item key is required');
  const item = await Item.loadByKey(key);
  if (!isBasketVisibleItem(item)) {
    throw new OpenApiError(404, 'item not found');
  }
  return item;
}

export async function getItemByDoi(doiRaw) {
  const { doi, item } = await loadItemByDoiOrThrow(doiRaw);
  await loadResources([item]);
  return { doi, item: item.toJSON() };
}

export async function getMarkdownByDoi(doiRaw) {
  const { doi, item } = await loadItemByDoiOrThrow(doiRaw);
  const ft = await getFullText(item.key, { statusOnly: true });
  if (!ft || ft.state !== 'done' || !ft.markdown) {
    throw new OpenApiError(404, 'markdown not available for doi', {
      doi,
      itemKey: item.key,
      state: ft?.state ?? null,
    });
  }
  return {
    doi,
    itemKey: item.key,
    state: ft.state,
    markdown: ft.markdown,
  };
}

export async function getPdfUrlByDoi(doiRaw) {
  const { doi, item } = await loadItemByDoiOrThrow(doiRaw);
  const attachmentKey = await findPdfAttachmentByItemId(item.id);
  if (!attachmentKey) {
    throw new OpenApiError(404, 'pdf not available for doi', {
      doi,
      itemKey: item.key,
    });
  }
  const signed = signPdfAccess(attachmentKey);
  return {
    doi,
    itemKey: item.key,
    attachmentKey,
    url: signed.url,
    expiresAt: signed.expiresAt,
    ttlSec: signed.ttlSec,
  };
}

export async function getOpenItemByKey(key) {
  const item = await loadItemByKeyOrThrow(key);
  await loadResources([item]);
  return { item: item.toJSON() };
}

export async function getMarkdownByKey(key) {
  const item = await loadItemByKeyOrThrow(key);
  const ft = await getFullText(item.key, { statusOnly: true });
  if (!ft || ft.state !== 'done' || !ft.markdown) {
    throw new OpenApiError(404, 'markdown not available for item', {
      itemKey: item.key,
      state: ft?.state ?? null,
    });
  }
  return { itemKey: item.key, state: ft.state, markdown: ft.markdown };
}

export async function getPdfUrlByKey(key) {
  const item = await loadItemByKeyOrThrow(key);
  const attachmentKey = await findPdfAttachmentByItemId(item.id);
  if (!attachmentKey) {
    throw new OpenApiError(404, 'pdf not available for item', { itemKey: item.key });
  }
  const signed = signPdfAccess(attachmentKey);
  return {
    itemKey: item.key,
    attachmentKey,
    url: signed.url,
    expiresAt: signed.expiresAt,
    ttlSec: signed.ttlSec,
  };
}

export async function getStructureByKey(key) {
  const item = await loadItemByKeyOrThrow(key);
  return getFullTextStructure(item.key);
}

export async function exportItemByKey(key, format = 'bibtex') {
  const item = await loadItemByKeyOrThrow(key);
  const normalized = String(format || 'bibtex').toLowerCase();
  if (!['bibtex', 'ris'].includes(normalized)) {
    throw new OpenApiError(400, 'format must be bibtex or ris');
  }
  return {
    format: normalized,
    content: normalized === 'ris' ? toRis(item.toJSON()) : toBibtex(item.toJSON()),
  };
}

export async function exportOpenArticles({ format = 'bibtex', q, ...filters }) {
  const normalized = String(format || 'bibtex').toLowerCase();
  if (!['bibtex', 'ris'].includes(normalized)) {
    throw new OpenApiError(400, 'format must be bibtex or ris');
  }
  const common = {
    search: q != null && String(q).trim() ? String(q).trim() : undefined,
    type: filters.type,
    journal: filters.journal,
    journals: filters.journals,
    yearFrom: filters.yearFrom,
    yearTo: filters.yearTo,
    basketOnly: true,
    requireDoiForArticles: true,
    includeDeleted: false,
    pageSize: 200,
    exportAll: true,
    hasPdf: filters.hasPdf,
    hasFullText: filters.hasFullText,
    yearStatus: filters.yearStatus,
    sortField: 'date',
    sortDir: 'desc',
  };
  const first = await Items.list({ ...common, page: 1 });
  const pages = [];
  const pageNumbers = Array.from(
    { length: Math.max(0, first.totalPages - 1) },
    (_, index) => index + 2,
  );
  // Keep bulk exports responsive without opening dozens of concurrent queries
  // for a large corpus.
  for (let index = 0; index < pageNumbers.length; index += 4) {
    const batch = pageNumbers.slice(index, index + 4);
    pages.push(...(await Promise.all(batch.map((page) => Items.list({ ...common, page })))));
  }
  const json = [first, ...pages].flatMap((page) => page.items.map((item) => item.toJSON()));
  return {
    format: normalized,
    content: normalized === 'ris' ? toRisBatch(json) : toBibtexBatch(json),
    count: json.length,
  };
}

export { getOpenFacets, getOpenOverviewStats, getOpenTimeline };

export function skillMarkdownDigest(markdown) {
  const hash = createHash('sha256')
    .update(String(markdown ?? ''), 'utf8')
    .digest('hex');
  return `sha256:${hash}`;
}

export function buildAgentSkillsIndex({ markdown }) {
  const body = String(markdown ?? '');
  return {
    $schema: AGENT_SKILLS_DISCOVERY_SCHEMA,
    skills: [
      {
        name: OTERO_OPEN_API_SKILL_NAME,
        type: 'skill-md',
        description: OTERO_OPEN_API_SKILL_DESCRIPTION,
        url: `${OTERO_OPEN_API_SKILL_NAME}/SKILL.md`,
        digest: skillMarkdownDigest(body),
      },
    ],
  };
}

export function buildSkillMarkdown({ baseUrl }) {
  const base = String(baseUrl || '').replace(/\/$/, '');
  return `---
name: ${OTERO_OPEN_API_SKILL_NAME}
description: ${OTERO_OPEN_API_SKILL_DESCRIPTION}
---

# Otero Open API

Read-only HTTP API for the Otero literature corpus.

## When to use

- Search papers by keyword (title, abstract, DOI, authors, full text)
- Search authors by name
- List an author's papers
- Discover journal lists and filter by journal or year range
- Resolve a DOI to metadata, MinerU markdown, or a PDF download URL
- Follow an item key to metadata, structured full text, BibTeX, or RIS
- Query facets, corpus coverage, and the publication timeline

## Base URL

\`${base}/api/open/v1\`

All endpoints are **GET** and **read-only**. Do not attempt POST/PATCH/DELETE against this namespace.

## Visibility

- Call \`/scopes\` to discover active editions. Use the same \`scope\` on all data requests, including key, DOI, author, resource, export and statistics requests.
- \`scope=ais\` is the default. Other choices include \`utd24\`, \`ft50\` and \`all\` (the deduplicated union of current lists). Membership applies to every publication year.
- Only non-deleted top-level items in that scope are public. Journal articles require a non-blank DOI.
- Use \`resources=1\` on metadata requests to include \`item.resources\` with canonical \`journal\`, \`pdf\` and \`fullText\` availability. Metadata and citations can be available without a PDF.
- The internal "待归档" (unfiled) bucket is never exposed

## Pagination

- \`page\` (default 1)
- \`pageSize\` (default 20, max 100)
- List responses: \`{ items, total, page, pageSize, totalPages }\`

## Shared filters

Use on \`/articles\`, \`/authors\`, \`/authors/:id/items\`, \`/search\`, \`/facets\`, and \`/stats/timeline\`:

| Param | Description |
|-------|-------------|
| \`journal\` | Exact journal name returned by /journals for this scope |
| \`journals\` | Comma-separated journal names (mutually exclusive with \`journal\`) |
| \`year\` | Exact publication year |
| \`yearFrom\` / \`yearTo\` | Inclusive year range |
| \`type\` | Item type, e.g. \`journalArticle\` |

## Endpoints

### Journal lists

\`GET ${base}/api/open/v1/scopes\`

Returns \`defaultScope\` and \`scopes\` with code, name, version, journalCount and journals.

### Journals

\`GET ${base}/api/open/v1/journals?scope=ais\`

### Search articles

\`GET ${base}/api/open/v1/articles?q=blockchain&yearFrom=2018&yearTo=2022&journal=MIS%20Quarterly&page=1&pageSize=20\`

\`q\` is optional (filter-only browsing is allowed).

### Export filtered articles

\`GET ${base}/api/open/v1/articles/export?q=platform&format=bibtex\`

\`format\` is \`bibtex\` (default) or \`ris\`.

### Facets

\`GET ${base}/api/open/v1/facets?q=platform&yearFrom=2020\`

Returns journal, year, item-type, DOI, PDF, and markdown availability counts for the filtered result set.

### Search authors

\`GET ${base}/api/open/v1/authors?q=Smith&page=1&pageSize=20\`

\`q\` is required.

### Author items

\`GET ${base}/api/open/v1/authors/{id}/items?page=1&pageSize=20\`

### Unified search

\`GET ${base}/api/open/v1/search?q=platform&page=1&pageSize=10\`

Returns \`{ q, articles, authors }\` (each bucket paginated).

### By DOI

\`GET ${base}/api/open/v1/items/by-doi?doi=10.1234/example\`

\`GET ${base}/api/open/v1/items/by-doi/markdown?doi=10.1234/example\`

\`GET ${base}/api/open/v1/items/by-doi/pdf-url?doi=10.1234/example\`

DOI may include an \`https://doi.org/\` prefix. \`pdf-url\` returns a short-lived signed URL (\`expiresAt\`, typically 10 minutes). Fetch \`pdf-url\` immediately before downloading; do not cache the file URL.

### By item key

Use the \`key\` returned by article and search results:

\`GET ${base}/api/open/v1/items/{key}\`

\`GET ${base}/api/open/v1/items/{key}/markdown\`

\`GET ${base}/api/open/v1/items/{key}/pdf-url\`

\`GET ${base}/api/open/v1/items/{key}/structure\`

\`GET ${base}/api/open/v1/items/{key}/export?format=bibtex\`

The structure response can include outline, figures, tables, equations, charts, references, footnotes, and publisher stamp.

### Statistics

For \`/articles\`, use \`hasPdf\` and \`hasFullText\` independently with \`1\` or \`0\`. Use \`yearStatus=missing\` for absent dates and \`yearStatus=invalid\` for unusable dates. The overview returns \`resourceCounts\` with \`both\`, \`pdfOnly\`, \`fullTextOnly\` and \`neither\`. The timeline and facets report \`missingYear\` and \`invalidYear\` separately.

\`GET ${base}/api/open/v1/stats/overview\`

\`GET ${base}/api/open/v1/stats/timeline?journal=MIS%20Quarterly\`

## Errors

- \`400\` invalid parameters
- \`404\` not found / markdown or PDF unavailable

## Agent tips

1. Call \`/journals?scope=...\` first if you need exact journal names for filters.
2. Prefer \`/search\` when the user query could match either papers or people.
3. When a search result already provides \`key\`, prefer key-based endpoints and avoid resolving the DOI again.
4. Fetch \`/items/{key}/structure\` when only references, tables, figures, or the outline are needed.
`;
}
