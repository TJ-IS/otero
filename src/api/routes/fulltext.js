import { Router } from 'express';
import { Item } from '../../models/Item.js';
import {
  parseItem,
  getFullText,
  getFullTextStructure,
  deleteFullText,
  enqueueBatchParse,
  retryFailed,
} from '../../services/fulltextService.js';
import { listFullTextPaged, getFullTextCounts } from '../../repositories/fulltextRepo.js';
import { hideFromPublic } from '../../services/itemVisibility.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

async function loadVisibleItem(req, key) {
  const it = await Item.loadByKey(key);
  if (!it || hideFromPublic(req, it)) return null;
  return it;
}

export const fulltextRouter = Router();

const ALLOWED_FILTERS = new Set(['all', 'active', 'done', 'failed']);

// GET /api/fulltext/pending?filter=&page=&pageSize=
// Paged task-log view. Returns current page plus per-state counts so the
// UI can render summary + pagination without a second round-trip.
fulltextRouter.get(
  '/fulltext/pending',
  asyncHandler(async (req, res) => {
    const filter = ALLOWED_FILTERS.has(req.query.filter) ? req.query.filter : 'all';
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize) || 50));
    const [{ items, total }, counts] = await Promise.all([
      listFullTextPaged({ filter, page, pageSize }),
      getFullTextCounts(),
    ]);
    res.json({
      items:
        req.query.compact === '1'
          ? items.map((item) => ({ ...item, tsv: null, plainText: null }))
          : items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      counts,
    });
  }),
);

// POST /api/fulltext/parse-batch  { keys: [key, ...] }
// Enqueues all items for background submission and returns immediately.
// Each valid item gets a 'submitting' DB row at once so it shows up in the
// task log; actual MinerU submission is drained by a bounded-concurrency
// queue in fulltextService.
fulltextRouter.post(
  '/fulltext/parse-batch',
  asyncHandler(async (req, res) => {
    const keys = Array.isArray(req.body?.keys) ? req.body.keys : [];
    if (keys.length === 0) return res.status(400).json({ error: 'keys required' });
    const summary = await enqueueBatchParse(keys);
    res.json({ results: [], summary });
  }),
);

// POST /api/fulltext/retry-failed
// Re-enqueues every row currently in 'failed' state. Useful after a burst
// of HTTP 429 rate-limit failures.
fulltextRouter.post(
  '/fulltext/retry-failed',
  asyncHandler(async (_req, res) => {
    const summary = await retryFailed();
    res.json({ summary });
  }),
);

// POST /api/items/:key/fulltext/parse  ?force=true
fulltextRouter.post(
  '/items/:key/fulltext/parse',
  asyncHandler(async (req, res) => {
    const it = await loadVisibleItem(req, req.params.key);
    if (!it) return res.status(404).json({ error: 'not found' });
    const force = req.query.force === 'true' || req.query.force === '1';
    try {
      const r = await parseItem(req.params.key, { force });
      res.json(r);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }),
);

// GET /api/items/:key/fulltext
fulltextRouter.get(
  '/items/:key/fulltext',
  asyncHandler(async (req, res) => {
    const it = await loadVisibleItem(req, req.params.key);
    if (!it) return res.status(404).json({ error: 'not found' });
    const row = await getFullText(req.params.key);
    if (req.query.compact === '1' && row?.itemID) {
      row.tsv = null;
      if (row.markdown?.trim()) row.plainText = null;
    }
    res.json(row);
  }),
);

// GET /api/items/:key/fulltext/structure
// Structured MinerU output (outline, figures, tables, equations, charts,
// references, footnotes, publisher stamp) derived from content_list.json.
fulltextRouter.get(
  '/items/:key/fulltext/structure',
  asyncHandler(async (req, res) => {
    const it = await loadVisibleItem(req, req.params.key);
    if (!it) return res.status(404).json({ error: 'not found' });
    res.json(await getFullTextStructure(req.params.key));
  }),
);

// DELETE /api/items/:key/fulltext
fulltextRouter.delete(
  '/items/:key/fulltext',
  asyncHandler(async (req, res) => {
    const it = await loadVisibleItem(req, req.params.key);
    if (!it) return res.status(404).json({ error: 'not found' });
    res.json(await deleteFullText(req.params.key));
  }),
);
