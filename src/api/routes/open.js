import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { getScopes } from '../../catalog/scope.js';
import {
  OpenApiError,
  invalidParameter,
  parseOpenFilters,
  listOpenJournals,
  listOpenMissingPdfDois,
  searchOpenArticles,
  searchOpenAuthors,
  getOpenAuthorItems,
  unifiedOpenSearch,
  getItemByDoi,
  getMarkdownByDoi,
  getPdfUrlByDoi,
  getOpenItemByKey,
  getMarkdownByKey,
  getPdfUrlByKey,
  getStructureByKey,
  exportItemByKey,
  exportOpenArticles,
  getOpenFacets,
  getOpenOverviewStats,
  getOpenTimeline,
  buildSkillMarkdown,
} from '../../services/openApiService.js';
import { requestBaseUrl } from '../../services/pdfAccess.js';

export const openRouter = Router();

function sendError(res, err) {
  if (err instanceof OpenApiError) {
    const body = { error: err.message };
    if (err.extra) Object.assign(body, err.extra);
    return res.status(err.status).json(body);
  }
  console.error('[open-api]', err);
  return res.status(500).json({ error: err.message || 'internal error' });
}

const parts = [
  'outline',
  'publisherStamp',
  'figures',
  'tables',
  'equations',
  'charts',
  'references',
  'footnotes',
];

function validateQuery(path, query) {
  for (const key of [
    'q',
    'year',
    'yearFrom',
    'yearTo',
    'searchIn',
    'match',
    'view',
    'parts',
    'resources',
    'hasPdf',
    'hasFullText',
    'yearStatus',
  ]) {
    if (query[key] != null && typeof query[key] !== 'string')
      throw invalidParameter(key, key + ' must be a single value', 'Pass ' + key + ' once');
  }
  if (query.searchIn != null || query.match != null) {
    if (
      !['/articles', '/articles/export', '/facets', '/stats/timeline'].includes(path) ||
      !['titleAbstract', 'fullText'].includes(query.searchIn)
    ) {
      throw invalidParameter(
        'searchIn',
        'invalid searchIn',
        'Use searchIn=titleAbstract or fullText on articles, articles/export, facets or stats/timeline',
      );
    }
    if (query.match != null && !['all', 'phrase'].includes(query.match)) {
      throw invalidParameter('match', 'invalid match', 'Use match=all or phrase');
    }
    if (!/[\p{L}\p{N}]/u.test(query.q ?? '')) {
      throw invalidParameter('q', 'q is required', 'Supply search terms with searchIn');
    }
  }
  const viewable =
    ['/scopes', '/articles', '/search'].includes(path) || /^\/authors\/[^/]+\/items$/.test(path);
  if (query.view != null && (!viewable || query.view !== 'compact')) {
    throw invalidParameter(
      'view',
      'invalid view',
      'Use view=compact on scopes, articles, search or author items',
    );
  }
  if (
    query.parts != null &&
    (!/^\/items\/[^/]+\/structure$/.test(path) ||
      query.parts.split(',').some((name) => !parts.includes(name.trim())))
  ) {
    throw invalidParameter('parts', 'invalid parts', 'On structure select from ' + parts.join(','));
  }
  for (const key of ['hasPdf', 'hasFullText', 'resources']) {
    if (query[key] != null && !['1', '0', 'true', 'false'].includes(query[key])) {
      throw invalidParameter(key, 'invalid ' + key, 'Use 1 or 0');
    }
  }
  if (query.yearStatus != null && !['missing', 'invalid'].includes(query.yearStatus)) {
    throw invalidParameter('yearStatus', 'invalid yearStatus', 'Use missing or invalid');
  }
}

openRouter.use((req, res, next) => {
  try {
    validateQuery(req.path, req.query);
  } catch (err) {
    return sendError(res, err);
  }
  next();
});

openRouter.get(
  '/scopes',
  asyncHandler(async (req, res) => {
    const scopes = await getScopes();
    const summaries =
      req.query.view === 'compact'
        ? scopes.map(({ code, name, version, journalCount }) => ({
            code,
            name,
            version,
            journalCount,
          }))
        : scopes;
    res.json({ defaultScope: 'ais', scopes: summaries });
  }),
);

openRouter.get('/journals', async (_req, res) => {
  try {
    res.json(await listOpenJournals());
  } catch (err) {
    sendError(res, err);
  }
});

openRouter.get('/journals/missing-pdf-dois', async (req, res) => {
  try {
    res.json(await listOpenMissingPdfDois(req.query));
  } catch (err) {
    sendError(res, err);
  }
});

openRouter.get('/items/by-doi/markdown', async (req, res) => {
  try {
    res.json(await getMarkdownByDoi(req.query.doi));
  } catch (err) {
    sendError(res, err);
  }
});

openRouter.get('/items/by-doi/pdf-url', async (req, res) => {
  try {
    const result = await getPdfUrlByDoi(req.query.doi);
    res.json({
      ...result,
      absoluteUrl: `${requestBaseUrl(req)}${result.url}`,
    });
  } catch (err) {
    sendError(res, err);
  }
});

openRouter.get('/items/by-doi', async (req, res) => {
  try {
    res.json(await getItemByDoi(req.query.doi));
  } catch (err) {
    sendError(res, err);
  }
});

openRouter.get('/items/:key/markdown', async (req, res) => {
  try {
    res.json(await getMarkdownByKey(req.params.key));
  } catch (err) {
    sendError(res, err);
  }
});

openRouter.get('/items/:key/pdf-url', async (req, res) => {
  try {
    const result = await getPdfUrlByKey(req.params.key);
    res.json({ ...result, absoluteUrl: `${requestBaseUrl(req)}${result.url}` });
  } catch (err) {
    sendError(res, err);
  }
});

openRouter.get('/items/:key/structure', async (req, res) => {
  try {
    const result = await getStructureByKey(req.params.key);
    if (!req.query.parts) return res.json(result);
    const selected = new Set([
      'state',
      'itemKey',
      'pageCount',
      ...req.query.parts.split(',').map((part) => part.trim()),
    ]);
    res.json(Object.fromEntries([...selected].sort().map((name) => [name, result[name]])));
  } catch (err) {
    sendError(res, err);
  }
});

openRouter.get('/items/:key/export', async (req, res) => {
  try {
    const result = await exportItemByKey(req.params.key, req.query.format);
    res.type(
      result.format === 'ris' ? 'application/x-research-info-systems' : 'application/x-bibtex',
    );
    res.send(result.content);
  } catch (err) {
    sendError(res, err);
  }
});

openRouter.get('/items/:key', async (req, res) => {
  try {
    res.json(await getOpenItemByKey(req.params.key));
  } catch (err) {
    sendError(res, err);
  }
});

openRouter.get('/SKILL.md', (req, res) => {
  const md = buildSkillMarkdown({ baseUrl: requestBaseUrl(req) });
  res.type('text/markdown; charset=utf-8').send(md);
});

openRouter.get('/articles', async (req, res) => {
  try {
    const filters = parseOpenFilters(req.query);
    res.json(
      await searchOpenArticles({
        q: req.query.q,
        ...filters,
      }),
    );
  } catch (err) {
    sendError(res, err);
  }
});

openRouter.get('/articles/export', async (req, res) => {
  try {
    const filters = parseOpenFilters(req.query);
    const result = await exportOpenArticles({
      q: req.query.q,
      format: req.query.format,
      ...filters,
    });
    const ext = result.format === 'ris' ? 'ris' : 'bib';
    res.setHeader('X-Export-Count', String(result.count));
    res.setHeader('Content-Disposition', `attachment; filename="otero-open-export.${ext}"`);
    res.type(
      result.format === 'ris' ? 'application/x-research-info-systems' : 'application/x-bibtex',
    );
    res.send(result.content);
  } catch (err) {
    sendError(res, err);
  }
});

openRouter.get('/facets', async (req, res) => {
  try {
    const filters = parseOpenFilters(req.query);
    res.json(await getOpenFacets({ q: req.query.q, ...filters }));
  } catch (err) {
    sendError(res, err);
  }
});

openRouter.get('/stats/overview', async (_req, res) => {
  try {
    res.json(await getOpenOverviewStats());
  } catch (err) {
    sendError(res, err);
  }
});

openRouter.get('/stats/timeline', async (req, res) => {
  try {
    const filters = parseOpenFilters(req.query);
    res.json(await getOpenTimeline({ q: req.query.q, ...filters }));
  } catch (err) {
    sendError(res, err);
  }
});

openRouter.get('/authors', async (req, res) => {
  try {
    const filters = parseOpenFilters(req.query);
    res.json(await searchOpenAuthors({ q: req.query.q, ...filters }));
  } catch (err) {
    sendError(res, err);
  }
});

openRouter.get('/authors/:id/items', async (req, res) => {
  try {
    const creatorId = Number(req.params.id);
    if (!/^[+-]?\d+$/.test(req.params.id) || !Number.isSafeInteger(creatorId)) {
      throw invalidParameter('id', 'invalid author id', 'Use the numeric id from /authors');
    }
    const filters = parseOpenFilters(req.query);
    res.json(await getOpenAuthorItems(creatorId, filters));
  } catch (err) {
    sendError(res, err);
  }
});

openRouter.get('/search', async (req, res) => {
  try {
    const filters = parseOpenFilters(req.query);
    res.json(await unifiedOpenSearch({ q: req.query.q, ...filters }));
  } catch (err) {
    sendError(res, err);
  }
});
