import { readFileSync } from 'node:fs';
import { query, queryOne } from '../db/connection.js';

// Use the same predicates and aggregation queries as the Go API.
function load(name) {
  return readFileSync(
    new URL(`../../server/internal/store/sql/${name}.sql`, import.meta.url),
    'utf8',
  );
}
export const searchHitsSQL = load('search_hits');
export const topicMetadataSQL = load('topic_metadata');
export const topicFulltextSQL = load('topic_fulltext');
export const legacySourcesSQL = load('legacy_sources');
export const searchPreviewSQL = load('search_preview');
export const searchPageSQL = load('search_page');
export const searchSnippetSQL = load('search_snippet');
export const pdfAttachmentsSQL = load('pdf_attachments');
export const hasPdfSQL = `i."itemID" IN (SELECT a."parentItemID" ${pdfAttachmentsSQL})`;
export const yearSQL = load('year');
export const journalYearsSQL = load('journal_years')
  .replace('/*year*/', yearSQL)
  .replace('/*pdf*/', hasPdfSQL);
export const journalMissingPdfDoisSQL = load('journal_missing_pdf_dois')
  .replace('/*year*/', yearSQL)
  .replace('/*pdf*/', hasPdfSQL);
export const facetsSQL = load('facets').replace('/*year*/', yearSQL);
const overview = load('overview').replace('/*pdf*/', hasPdfSQL);
const timeline = load('timeline').replace('/*year*/', yearSQL);

export function resourceConditions({ hasPdf, hasFullText, yearStatus }) {
  const clauses = [];
  for (const [value, predicate] of [
    [hasPdf, hasPdfSQL],
    [
      hasFullText,
      `EXISTS (SELECT FROM "itemFullText" ft WHERE ft."itemID"=i."itemID" AND ft.state='done')`,
    ],
  ]) {
    if (value == null || value === '') continue;
    if (['true', '1'].includes(String(value))) clauses.push(predicate);
    else if (['false', '0'].includes(String(value))) clauses.push(`NOT ${predicate}`);
    else clauses.push('FALSE');
  }
  if (yearStatus) {
    const check = `EXISTS(SELECT FROM "itemData" d JOIN "itemDataValues" v USING("valueID") WHERE d."itemID"=i."itemID" AND d."fieldID"=(SELECT "fieldID" FROM fields WHERE "fieldName"='date') AND `;
    if (yearStatus === 'missing') clauses.push(`NOT ${check}btrim(v.value)<>'')`);
    else if (yearStatus === 'invalid') clauses.push(`${check}${yearSQL}=-1)`);
    else clauses.push('FALSE');
  }
  return clauses;
}
export function overviewStats(journals, params, editor = false) {
  return queryOne(
    overview.replace('/*journals*/', journals).replace('/*editor*/', editor ? 'TRUE' : 'FALSE'),
    params,
  );
}
export async function timelineStats(where, params) {
  const rows = await query(timeline.replace('/*visible*/', where), params);
  return {
    years: rows.filter((r) => r.year > 0),
    missingYear: rows.find((r) => r.year === 0)?.count ?? 0,
    invalidYear: rows.find((r) => r.year === -1)?.count ?? 0,
  };
}
