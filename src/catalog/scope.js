import { pdfAttachmentsSQL } from '../repositories/metrics.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { query } from '../db/connection.js';
import { JOURNAL_WHITELIST, UNFILED } from '../services/journalWhitelist.js';

const requests = new AsyncLocalStorage();
export const requestScope = () => requests.getStore();
export const journalNames = () => requestScope()?.names ?? JOURNAL_WHITELIST;

export async function getScopes(code = '') {
  const rows = await query(
    `SELECT m.scope,m.name,m.label,m.source_url,j.journal_id,j.title,j.title_short,j.publisher,j.homepage_url
    FROM catalog_members m JOIN journals j USING(journal_id)
    WHERE $1 IN ('','all','maintenance') OR m.scope=$1
    ORDER BY CASE m.scope WHEN 'ais' THEN 0 WHEN 'utd24' THEN 1 WHEN 'ft50' THEN 2 ELSE 3 END,
      m.scope,m.position NULLS LAST,j.journal_id`,
    [code],
  );
  const scopes = new Map();
  const union = new Map();
  for (const row of rows) {
    if (!scopes.has(row.scope))
      scopes.set(row.scope, {
        code: row.scope,
        name: row.name,
        version: row.label,
        ...(row.source_url ? { source: row.source_url } : {}),
        journalCount: 0,
        journals: [],
      });
    const scope = scopes.get(row.scope);
    const journal = {
      name: row.title,
      abbr: row.title_short || '',
      publisher: row.publisher || '',
      ...(row.homepage_url ? { homepage: row.homepage_url } : {}),
    };
    Object.defineProperty(journal, 'id', { value: row.journal_id });
    union.set(journal.id, journal);
    scope.journals.push(journal);
    scope.journalCount++;
  }
  const lists = [...scopes.values()];
  if (!code || code === 'all' || code === 'maintenance') {
    const all = {
      code: code || 'all',
      name: 'All journals',
      version: lists.map((s) => `${s.code}@${s.version}`).join(','),
      journalCount: union.size,
      journals: [...union.values()],
    };
    if (code) return [all];
    lists.push(all);
  }
  return lists;
}

export async function resolveScope(req, res, next) {
  const code = req.query.scope || 'ais';
  const open = req.path.toLowerCase().startsWith('/open/v1/');
  const editor = !open && !!req.auth?.canEdit;
  function invalidScope(error) {
    const detail = open
      ? { code: 'INVALID_PARAMETER', param: 'scope', hint: 'Choose one code from /scopes' }
      : {};
    return res.status(400).json({ error, ...detail });
  }
  if (typeof code !== 'string') return invalidScope('scope must be a single value');
  if (code === 'maintenance' && !editor) {
    if (open) return invalidScope('scope unavailable');
    return res.status(403).json({ error: 'scope unavailable' });
  }
  const [scope] = await getScopes(code);
  if (!scope) return invalidScope(`unknown scope: ${code}`);
  res.set('Cache-Control', 'private, no-store');
  requests.run(
    {
      ...scope,
      editor,
      resources: req.query.resources === '1' || (open && req.query.resources === 'true'),
      names: scope.journals.map((j) => j.name),
    },
    next,
  );
}

// The reference server and CLI share the same filter builder. CLI calls
// outside HTTP retain their explicit basketOnly option.
export function journalCondition(params, { journal, journals, basketOnly = true } = {}) {
  const scope = requestScope();
  const selection = journal ? [journal] : journals;
  if (scope) {
    if (journal === UNFILED && scope.code !== 'maintenance') return 'FALSE';
    if (scope.code === 'maintenance' && !selection?.length) return 'TRUE';
    const ids = scope.journals
      .filter((j) => !selection?.length || journal === UNFILED || selection.includes(j.name))
      .map((j) => j.id);
    const index = params.push(ids);
    return journal === UNFILED
      ? `(i.journal_id IS NULL OR i.journal_id<>ALL($${index}::int[]))`
      : `i.journal_id=ANY($${index}::int[])`;
  }
  if (!basketOnly && !selection?.length) return 'TRUE';
  const titles = selection?.length && journal !== UNFILED ? selection : JOURNAL_WHITELIST;
  const condition = `EXISTS(SELECT FROM journals j WHERE j.journal_id=i.journal_id AND j.title=ANY($${params.push(titles)}::text[]))`;
  return journal === UNFILED ? `NOT ${condition}` : condition;
}

export function visibleCondition(params) {
  const scope = requestScope();
  const topLevel = 'i.deleted=0 AND i."parentItemID" IS NULL';
  if (!scope) return topLevel;
  const base = `${topLevel} AND ${journalCondition(params)}`;
  if (scope?.editor) return base;
  return `${base} AND (i."itemTypeID"<>(SELECT "itemTypeID" FROM "itemTypes" WHERE "typeName"='journalArticle')
    OR EXISTS(SELECT FROM "itemData" d JOIN fields f USING("fieldID") JOIN "itemDataValues" v USING("valueID")
      WHERE d."itemID"=i."itemID" AND f."fieldName"='DOI' AND btrim(v.value)<>''))`;
}

export async function loadResources(items) {
  if (!requestScope()?.resources || !items.length) return;
  const rows = await query(
    `SELECT i."itemID", j.title AS journal,
    i."itemID" IN (SELECT a."parentItemID" ${pdfAttachmentsSQL} AND a."parentItemID" = ANY($1::int[])) AS pdf,
    EXISTS(SELECT FROM "itemFullText" ft WHERE ft."itemID"=i."itemID" AND ft.state='done') AS "fullText"
    FROM items i LEFT JOIN journals j USING(journal_id) WHERE i."itemID"=ANY($1::int[])`,
    [items.map((i) => i.id)],
  );
  const byId = new Map(
    rows.map(({ itemID, journal, pdf, fullText }) => [
      itemID,
      { ...(journal ? { journal } : {}), pdf, fullText },
    ]),
  );
  for (const item of items) item.resources = byId.get(item.id);
}
