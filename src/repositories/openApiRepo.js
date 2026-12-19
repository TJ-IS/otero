import { config } from '../config.js';
import {
  overviewStats,
  timelineStats,
  facetsSQL,
  journalMissingPdfDoisSQL,
  resourceConditions,
  hasPdfSQL,
  pdfAttachmentsSQL,
} from './metrics.js';
import { query, queryOne } from '../db/connection.js';
import { appendDoiRequiredForArticles, fieldIdByName, stagedHits } from './itemRepo.js';
import { journalNames, journalCondition } from '../catalog/scope.js';

export async function getJournalMissingPdfDois(journal) {
  const params = [];
  const sql = journalMissingPdfDoisSQL.replace(
    '/*journals*/',
    journalCondition(params, { journal }),
  );
  return { journal, years: await query(sql, params) };
}

async function buildOpenWhere(
  {
    q,
    journal,
    journals,
    yearFrom,
    yearTo,
    type,
    hasPdf,
    hasFullText,
    yearStatus,
    searchIn,
    match,
  } = {},
  { joinedDOI = false } = {},
) {
  const params = [];
  const where = [
    'i.deleted = 0',
    'i."parentItemID" IS NULL',
    journalCondition(params, { journal, journals }),
    ...resourceConditions({ hasPdf, hasFullText, yearStatus }),
  ];

  if (type) {
    params.push(type);
    where.push(`EXISTS (
      SELECT 1 FROM "itemTypes" filter_type
      WHERE filter_type."itemTypeID" = i."itemTypeID" AND filter_type."typeName" = $${params.length}
    )`);
  }

  if (yearFrom != null || yearTo != null) {
    const clauses = [];
    if (yearFrom != null) {
      params.push(String(yearFrom));
      clauses.push(
        `substring(year_v.value from '(1[5-9][0-9]{2}|20[0-9]{2})') >= $${params.length}`,
      );
    }
    if (yearTo != null) {
      params.push(String(yearTo));
      clauses.push(
        `substring(year_v.value from '(1[5-9][0-9]{2}|20[0-9]{2})') <= $${params.length}`,
      );
    }
    where.push(`EXISTS (
      SELECT 1 FROM "itemData" year_d
      JOIN fields year_f ON year_f."fieldID" = year_d."fieldID" AND year_f."fieldName" = 'date'
      JOIN "itemDataValues" year_v ON year_v."valueID" = year_d."valueID"
      WHERE year_d."itemID" = i."itemID" AND ${clauses.join(' AND ')}
    )`);
  }

  const needle = q == null ? '' : String(q).trim();
  if (needle && (config.searchPipeline === 'staged' || searchIn)) {
    const hits = await stagedHits(needle, params, { searchIn, match });
    where.push(`i."itemID" IN (SELECT "itemID" FROM (${hits.sql}) hits)`);
  } else if (needle) where.push(await openSearchFilter(needle, params));
  if (!joinedDOI) await appendDoiRequiredForArticles(where, params, params.length + 1);
  return { sql: where.join(' AND '), params };
}

// Use a set of search hits for both facets and timeline so PostgreSQL can use the search indexes.
async function openSearchFilter(needle, params) {
  let p = params.length + 1;
  const likeParam = p++;
  const ftsParam = p++;
  params.push(`%${needle}%`, needle);
  const fieldIds = [];
  for (const name of ['title', 'abstractNote', 'publicationTitle', 'DOI']) {
    const id = await fieldIdByName(name);
    if (id != null) fieldIds.push(id);
  }
  const fieldParams = fieldIds.length
    ? fieldIds
        .map((id) => {
          params.push(id);
          return `$${p++}`;
        })
        .join(',')
    : 'NULL';
  return `i."itemID" IN (
        SELECT ft."itemID"
        FROM "itemFullText" ft
        WHERE ft.state = 'done'
          AND ft.tsv @@ plainto_tsquery('simple', $${ftsParam})
        UNION
        SELECT d."itemID"
        FROM "itemData" d
        JOIN "itemDataValues" v ON v."valueID" = d."valueID"
        WHERE d."fieldID" IN (${fieldParams})
          AND v.value ILIKE $${likeParam}
        UNION
        SELECT ic."itemID"
        FROM "itemCreators" ic
        JOIN creators c ON c."creatorID" = ic."creatorID"
        WHERE (COALESCE(c."firstName", '') || ' ' || COALESCE(c."lastName", '')) ILIKE $${likeParam}
    )`;
}

export async function getOpenFacets(filters = {}) {
  const { sql, params } = await buildOpenWhere(filters, { joinedDOI: true });
  const pdf =
    config.searchPipeline === 'staged' && String(filters.q ?? '').trim()
      ? `EXISTS (SELECT 1 ${pdfAttachmentsSQL} AND a."parentItemID"=i."itemID")`
      : hasPdfSQL;
  const bundled = await queryOne(
    facetsSQL.replace('/*filters*/', sql).replace('/*pdf*/', pdf),
    params,
  );

  const fieldRows = bundled?.fieldRows || [];
  const typeRows = bundled?.typeRows || [];
  const availability = bundled?.availability || { withDoi: 0, withPdf: 0, withMarkdown: 0 };

  const journals = fieldRows
    .filter((row) => row.field === 'publicationTitle' && journalNames().includes(row.value))
    .sort((a, b) => journalNames().indexOf(a.value) - journalNames().indexOf(b.value))
    .map(({ value, count }) => ({ value, count }));
  const yearCounts = new Map();
  for (const row of fieldRows) {
    if (row.field !== 'date') continue;
    const year = Number(row.value);
    yearCounts.set(year, (yearCounts.get(year) || 0) + row.count);
  }

  return {
    journals,
    missingYear: yearCounts.get(0) ?? 0,
    invalidYear: yearCounts.get(-1) ?? 0,
    years: [...yearCounts]
      .filter(([v]) => v > 0)
      .sort((a, b) => a[0] - b[0])
      .map(([value, count]) => ({ value, count })),
    types: typeRows,
    availability,
  };
}

export async function getOpenOverviewStats() {
  const params = [];
  const {
    totalItems,
    totalAuthors,
    withDoi,
    withPdf,
    withMarkdown,
    resourceCounts,
    fulltext,
    itemTypes,
  } = await overviewStats(journalCondition(params), params);
  return {
    totalItems,
    totalAuthors,
    withDoi,
    withPdf,
    withMarkdown,
    resourceCounts,
    fulltext,
    itemTypes,
    journalCount: journalNames().length,
  };
}
export async function getOpenTimeline(filters = {}) {
  const { sql, params } = await buildOpenWhere(filters);
  return timelineStats(sql, params);
}
