import { readFileSync } from 'node:fs';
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
import { journalNames, loadResources, requestScope } from '../catalog/scope.js';
import { UNFILED } from './journalWhitelist.js';
import { isBasketVisibleItem } from './itemVisibility.js';
import { normalizeDoi } from '../utils/doi.js';
import { signPdfAccess } from './pdfAccess.js';

const skillTemplate = readFileSync(
  new URL('../../server/internal/httpapi/otero-open-api/SKILL.md', import.meta.url),
  'utf8',
);
const [skillHeader] = skillTemplate.split('\n---\n', 1);
export const OTERO_OPEN_API_SKILL_NAME = skillHeader.match(/^name: (.+)$/m)[1].trim();
export const OTERO_OPEN_API_SKILL_DESCRIPTION = skillHeader.match(/^description: (.+)$/m)[1].trim();
export const AGENT_SKILLS_DISCOVERY_SCHEMA =
  'https://schemas.agentskills.io/discovery/0.2.0/schema.json';

export class OpenApiError extends Error {
  constructor(status, message, extra = null) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function unknownJournal(param, name) {
  const scope = requestScope();
  const suggestions = (scope?.journals ?? [])
    .filter((j) => [j.name, j.abbr].some((value) => value?.toLowerCase() === name.toLowerCase()))
    .map((j) => j.name);
  return new OpenApiError(400, 'unknown journal: ' + name, {
    code: 'UNKNOWN_JOURNAL',
    param,
    hint: 'Use an exact journal name from /journals?scope=' + (scope?.code ?? 'ais'),
    ...(suggestions.length ? { suggestions } : {}),
  });
}

export function invalidParameter(param, error, hint) {
  return new OpenApiError(400, error, { code: 'INVALID_PARAMETER', param, hint });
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
    throw invalidParameter(
      'journal',
      'use either journal or journals, not both',
      'Use journal for one name or journals for a list',
    );
  }

  let journal = null;
  let journals = null;

  if (hasJournal) {
    journal = String(query.journal).trim();
    if (journal === UNFILED) {
      throw invalidParameter(
        'journal',
        'journal "待归档" is not available on the open API',
        'Use one exact name from /journals',
      );
    }
    if (!journalNames().includes(journal)) {
      throw unknownJournal('journal', journal);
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
      if (!match) throw unknownJournal('journals', rest.split(',')[0].trim());
      journals.push(match);
      rest = rest.slice(match.length).replace(/^[,\s]+/, '');
    }
    if (!journals.length)
      throw invalidParameter(
        'journals',
        'journals must list at least one journal name',
        'Use exact names from /journals',
      );
  }

  function readYear(key) {
    const raw = query[key];
    if (raw == null || raw === '') return null;
    const value = String(raw).trim();
    if (!/^\d{4}$/.test(value)) {
      throw invalidParameter(
        key,
        'invalid ' + key,
        'Use a four-digit year or yearFrom and yearTo for a range',
      );
    }
    return Number(value);
  }
  const year = readYear('year');
  let yearFrom = readYear('yearFrom');
  let yearTo = readYear('yearTo');

  // Intersect explicit year into the from/to window.
  if (year != null) {
    yearFrom = yearFrom == null ? year : Math.max(yearFrom, year);
    yearTo = yearTo == null ? year : Math.min(yearTo, year);
  }

  if (yearFrom != null && yearTo != null && yearFrom > yearTo) {
    throw invalidParameter(
      'yearFrom',
      'yearFrom cannot be greater than yearTo',
      'Use an inclusive range containing the requested year',
    );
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
    searchIn: query.searchIn,
    match: query.match,
    compact: query.view === 'compact',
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
    throw invalidParameter(
      'journal',
      'a single journal is required',
      'Use one exact name from /journals',
    );
  }
  const filters = parseOpenFilters({ journal });
  return getJournalMissingPdfDois(filters.journal);
}

function presentArticle(item, compact) {
  const data = item.toJSON();
  if (!compact) return data;
  const { title, publicationTitle, date, DOI } = data.fields;
  const { matchedFields, preview } = item;
  const field = matchedFields?.includes('abstractNote') ? 'abstractNote' : 'fullText';
  return {
    key: data.key,
    itemType: data.itemType,
    fields: { title, publicationTitle, date, DOI },
    creators: data.creators.map(({ id, firstName, lastName, creatorType }) => ({
      id,
      firstName,
      lastName,
      creatorType,
    })),
    matchedFields,
    ...(preview ? { snippet: { field, text: preview } } : {}),
    resources: data.resources,
  };
}

function toArticlePage(result, compact) {
  return {
    items: result.items.map((it) => presentArticle(it, compact)),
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
    compact: filters.compact,
    hasPdf: filters.hasPdf,
    hasFullText: filters.hasFullText,
    yearStatus: filters.yearStatus,
    searchIn: filters.searchIn,
    match: filters.match,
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
  return toArticlePage(result, filters.compact);
}

export async function searchOpenAuthors({ q, ...filters }) {
  const needle = q != null ? String(q).trim() : '';
  if (!needle) throw invalidParameter('q', 'q is required', 'Supply a non-empty search term');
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
  const items = loaded.filter(Boolean).map((it) => presentArticle(it, filters.compact));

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
  if (!needle) throw invalidParameter('q', 'q is required', 'Supply a non-empty search term');
  const [articles, authors] = await Promise.all([
    searchOpenArticles({ q: needle, ...filters }),
    searchOpenAuthors({ q: needle, ...filters }),
  ]);
  return { q: needle, articles, authors };
}

async function loadItemByDoiOrThrow(doiRaw) {
  const doi = normalizeDoi(doiRaw);
  if (!doi) throw invalidParameter('doi', 'doi is required', 'Supply a DOI or a doi.org URL');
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
    throw invalidParameter(
      'format',
      'format must be bibtex or ris',
      'Use format=bibtex or format=ris',
    );
  }
  return {
    format: normalized,
    content: normalized === 'ris' ? toRis(item.toJSON()) : toBibtex(item.toJSON()),
  };
}

export async function exportOpenArticles({ format = 'bibtex', q, ...filters }) {
  const normalized = String(format || 'bibtex').toLowerCase();
  if (!['bibtex', 'ris'].includes(normalized)) {
    throw invalidParameter(
      'format',
      'format must be bibtex or ris',
      'Use format=bibtex or format=ris',
    );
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
    searchIn: filters.searchIn,
    match: filters.match,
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
  return skillTemplate.replaceAll('__BASE_URL__', () => base);
}
