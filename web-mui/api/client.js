// Thin fetch wrapper for the Otero REST API. All paths are relative to the
// Frontend origin, which proxies API traffic to Go.

import { openURL } from '../lib/api.js';

let currentScope = 'ais';
let requestKey;
let controller = new AbortController();

// A short-lived, in-memory cache for browsing. Replacing the map also isolates
// requests still finishing under an old scope, account or collection version.
let recentReads = new Map();
let prefetch = null;

export function clearBrowseCache() {
  recentReads = new Map();
  prefetch = null;
}

export function setRequestScope(code, key) {
  if (requestKey === key) return;
  requestKey = key;
  currentScope = code;
  clearBrowseCache();
  controller.abort();
  controller = new AbortController();
}

function scopedRequest(path, scope) {
  const url = new URL(path, location.origin);
  url.searchParams.set('scope', scope);
  return url.pathname + url.search;
}

let authToken = null;

export function setAuthToken(token) {
  if (authToken !== token) clearBrowseCache();
  authToken = token;
}

export function getAuthToken() {
  return authToken;
}

async function req(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  const { scope = currentScope, ...options } = opts;
  if (/^\/api\/(items|journals|stats|authors|collections|merkle)(?:[/?]|$)/.test(path)) {
    path = scopedRequest(path, scope);
    if (!options.method)
      options.signal = options.signal
        ? AbortSignal.any([controller.signal, options.signal])
        : controller.signal;
  }
  const { captureTime, timeoutMs = 30000, ...request } = options;
  if (!request.method) {
    const timeout = AbortSignal.timeout(timeoutMs);
    request.signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
  }
  const res = await fetch(path, { ...request, headers });
  if (res.ok && request.method && /^\/api\/(items|collections|fulltext)(?:[/?]|$)/.test(path)) {
    clearBrowseCache();
  }
  if (captureTime) captureTime(res.headers.get('X-Stats-Generated-At'));
  if (!res.ok) {
    let detail;
    try {
      detail = (await res.json()).error;
    } catch {
      detail = res.statusText;
    }
    throw Object.assign(new Error(`${res.status} ${detail || ''}`.trim()), { status: res.status });
  }
  if (res.status === 204) return null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) return res.json();
  return res.text();
}

async function readForBrowsing(path, options) {
  const cache = recentReads;
  const key = scopedRequest(path, options.scope ?? currentScope);
  const cached = cache.get(key);
  if (cached?.expires > Date.now()) return cached.value;
  if (prefetch?.key === key) {
    try {
      return await prefetch.promise;
    } catch (error) {
      // A failed speculative read should not prevent the explicit selection.
      if (cache !== recentReads) throw error;
      options.signal?.throwIfAborted();
    }
  }

  const value = await req(path, options);
  // Polling must see every transition, including a new extraction after a failure.
  if (options.signal?.aborted || !value || typeof value !== 'object') return value;
  if ('state' in value && (value.state !== 'done' || value.errMsg)) return value;
  if ((value.markdown?.length || 0) + (value.plainText?.length || 0) > 1_000_000) return value;
  cache.delete(key);
  cache.set(key, { expires: Date.now() + 30_000, value });
  if (cache.size > 16) cache.delete(cache.keys().next().value);
  return value;
}

export const api = {
  // Auth
  async getMe(options) {
    return req('/api/auth/me', options);
  },
  async getNonce(address) {
    return req(`/api/auth/nonce?address=${encodeURIComponent(address)}`).then((r) => r.message);
  },
  async verifyWallet(address, nonce, signature) {
    return req('/api/auth/verify', {
      method: 'POST',
      body: JSON.stringify({ address, nonce, signature }),
    });
  },

  // Items
  listItems({
    type,
    journal,
    collection,
    search,
    year,
    yearFrom,
    yearTo,
    hasPdf,
    hasFullText,
    yearStatus,
    topLevel = true,
    includeDeleted = false,
    page = 1,
    pageSize = 100,
    sortField = 'dateModified',
    sortDir = 'desc',
    libraryRows = false,
    reuse = false,
    signal,
  } = {}) {
    const qs = new URLSearchParams({ resources: '1' });
    if (libraryRows) qs.set('view', 'library');
    for (const [field, value] of Object.entries({ hasPdf, hasFullText, yearStatus }))
      if (value != null && value !== '') qs.set(field, String(value));
    if (type) qs.set('type', type);
    if (journal) qs.set('journal', journal);
    if (collection) qs.set('collection', collection);
    if (search) qs.set('search', search);
    if (year != null && year !== '') qs.set('year', String(year));
    if (yearFrom != null && yearFrom !== '') qs.set('yearFrom', String(yearFrom));
    if (yearTo != null && yearTo !== '') qs.set('yearTo', String(yearTo));
    qs.set('topLevel', String(topLevel));
    if (includeDeleted) qs.set('includeDeleted', 'true');
    qs.set('page', String(page));
    qs.set('pageSize', String(pageSize));
    qs.set('sortField', sortField);
    qs.set('sortDir', sortDir);
    const read = reuse && page === 1 ? readForBrowsing : req;
    return read(`/api/items?${qs.toString()}`, { signal });
  },
  listItemKeys({
    type,
    journal,
    collection,
    search,
    year,
    yearFrom,
    yearTo,
    hasPdf,
    hasFullText,
    yearStatus,
    includeDeleted = false,
  } = {}) {
    const qs = new URLSearchParams({ resources: '1' });
    for (const [field, value] of Object.entries({ hasPdf, hasFullText, yearStatus }))
      if (value != null && value !== '') qs.set(field, String(value));
    if (type) qs.set('type', type);
    if (journal) qs.set('journal', journal);
    if (collection) qs.set('collection', collection);
    if (search) qs.set('search', search);
    if (year != null && year !== '') qs.set('year', String(year));
    if (yearFrom != null && yearFrom !== '') qs.set('yearFrom', String(yearFrom));
    if (yearTo != null && yearTo !== '') qs.set('yearTo', String(yearTo));
    if (includeDeleted) qs.set('includeDeleted', 'true');
    return req(`/api/items/keys?${qs.toString()}`).then((r) => r.keys);
  },
  fetchItemExport(key, format = 'bibtex', options) {
    return req(`/api/items/${key}/export?format=${format}`, options);
  },
  getItem(key, { reuse = false, ...options } = {}) {
    const read = reuse ? readForBrowsing : req;
    return read(`/api/items/${encodeURIComponent(key)}?resources=1`, options);
  },
  prefetchItem(key) {
    if (prefetch) return;
    const path = `/api/items/${encodeURIComponent(key)}?resources=1`;
    const pending = {
      key: scopedRequest(path, currentScope),
      promise: readForBrowsing(path, { priority: 'low' }),
    };
    prefetch = pending;
    pending.promise
      .catch(() => null)
      .finally(() => {
        if (prefetch === pending) prefetch = null;
      });
  },
  getItemAttachments(key, options) {
    return req(`/api/items/${key}/attachments`, options).then((r) => r.attachments);
  },
  getItemPdfUrl(key, { attachment, ...options } = {}) {
    const qs = new URLSearchParams();
    if (attachment) qs.set('attachment', attachment);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return req(`/api/items/${key}/pdf-url${suffix}`, options);
  },
  logClientActivity({ path }) {
    return req('/api/activity/client', { method: 'POST', body: JSON.stringify({ path }) }).catch(
      () => null,
    );
  },
  createItem(body) {
    return req('/api/items', { method: 'POST', body: JSON.stringify(body) });
  },
  updateItem(key, body, scope) {
    return req(`/api/items/${key}`, { scope, method: 'PATCH', body: JSON.stringify(body) });
  },
  deleteItem(key, permanent = false, scope) {
    const qs = permanent ? '?permanent=true' : '';
    return req(`/api/items/${key}${qs}`, { scope, method: 'DELETE' });
  },

  // Collections
  listCollections(options) {
    return req('/api/collections', options).then((r) => r.collections);
  },
  createCollection({ name, parentKey }) {
    return req('/api/collections', { method: 'POST', body: JSON.stringify({ name, parentKey }) });
  },
  deleteCollection(key, permanent = false) {
    const qs = permanent ? '?permanent=true' : '';
    return req(`/api/collections/${key}${qs}`, { method: 'DELETE' });
  },
  addItemToCollection(collectionKey, itemKey) {
    return req(`/api/collections/${collectionKey}/items`, {
      method: 'POST',
      body: JSON.stringify({ itemKey }),
    });
  },

  // Journals
  listJournals(options) {
    return req('/api/journals', options).then((r) => r.journals);
  },
  getJournalMissingPdfDois({ journal, signal }) {
    const scope = currentScope === 'maintenance' ? 'all' : currentScope;
    return req(openURL('/journals/missing-pdf-dois', { scope, journal }), { signal });
  },

  // Authors
  authorGraphPath(options = {}) {
    const normalized = typeof options === 'number' ? { minPapers: options } : options;
    const { minPapers, minCollaborations, journal, yearFrom, yearTo } = normalized || {};
    const qs = new URLSearchParams();
    if (minPapers != null) qs.set('minPapers', String(minPapers));
    if (minCollaborations != null) qs.set('minCollaborations', String(minCollaborations));
    if (journal) qs.set('journal', journal);
    if (yearFrom != null && yearFrom !== '') qs.set('yearFrom', String(yearFrom));
    if (yearTo != null && yearTo !== '') qs.set('yearTo', String(yearTo));
    const query = qs.toString();
    return `/api/authors/graph${query ? `?${query}` : ''}`;
  },
  getAuthor(id, { page = 1, pageSize = 50, ...options } = {}) {
    return req(`/api/authors/${encodeURIComponent(id)}?page=${page}&pageSize=${pageSize}`, options);
  },

  // Dashboard stats
  async statistics(path, { signal, force = false } = {}) {
    let generatedAt = Date.now();
    if (force) path += path.includes('?') ? '&refresh=1' : '?refresh=1';
    const value = await req(path, {
      signal,
      captureTime: (stamp) => {
        if (stamp) generatedAt = Date.parse(stamp) || generatedAt;
      },
    });
    return { value, generatedAt };
  },
  getStatsDoiCoverageMissing({ journal, year, page, pageSize, q, signal } = {}) {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries({ journal, year, page, pageSize, q }))
      if (value != null && value !== '') qs.set(key, String(value));
    return req(`/api/stats/doi-coverage/missing?${qs}`, { signal });
  },

  // Import
  uploadPdf(file) {
    const fd = new FormData();
    fd.append('pdf', file);
    const headers = {};
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    return fetch('/api/import/pdf', { method: 'POST', headers, body: fd }).then(async (res) => {
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'upload failed');
      return json;
    });
  },

  // Full-text (MinerU)
  parseFulltext(key, { force = false, scope } = {}) {
    const qs = force ? '?force=true' : '';
    return req(`/api/items/${key}/fulltext/parse${qs}`, { scope, method: 'POST' });
  },
  getFulltext(key, { reuse = false, ...options } = {}) {
    const read = reuse ? readForBrowsing : req;
    return read(`/api/items/${key}/fulltext?compact=1`, options);
  },
  getFulltextStructure(key, options) {
    return req(`/api/items/${key}/fulltext/structure`, options);
  },
  deleteFulltext(key, scope) {
    return req(`/api/items/${key}/fulltext`, { scope, method: 'DELETE' });
  },
  parseFulltextBatch(keys) {
    return req('/api/fulltext/parse-batch', { method: 'POST', body: JSON.stringify({ keys }) });
  },
  retryFailedFulltext() {
    return req('/api/fulltext/retry-failed', { method: 'POST' });
  },
  listFulltextPending({ signal, filter = 'all', page = 1, pageSize = 50 } = {}) {
    const qs = new URLSearchParams({ filter, page: String(page), pageSize: String(pageSize) });
    return req(`/api/fulltext/pending?compact=1&${qs}`, { signal });
  },
  calibrateItem(key, scope) {
    return req(`/api/items/${key}/calibrate`, { scope, method: 'POST' });
  },
  enrichFromCrossref(key, { doi, fields, creators, itemType, scope } = {}) {
    return req(`/api/items/${key}/crossref`, {
      scope,
      method: 'POST',
      body: JSON.stringify({ doi, fields, creators, itemType }),
    });
  },

  // Admin
  getAdminStatus(options) {
    return req('/api/admin/status', options);
  },
  getAdminTrash({ signal, page = 1, pageSize = 50 } = {}) {
    const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    return req(`/api/admin/trash?${qs.toString()}`, { signal });
  },
  emptyAdminTrash() {
    return req('/api/admin/trash', { method: 'DELETE' });
  },
  getAdminDuplicates(options) {
    return req('/api/admin/duplicates', options);
  },
  checkAdminDuplicates({ signal, doi, title, author, limit } = {}) {
    const qs = new URLSearchParams();
    if (doi) qs.set('doi', doi);
    if (title) qs.set('title', title);
    if (author) qs.set('author', author);
    if (limit) qs.set('limit', String(limit));
    return req(`/api/admin/duplicates?${qs.toString()}`, { signal });
  },
  getAdminReconcile({ signal, force = false } = {}) {
    return req(`/api/admin/reconcile${force ? '?force=1' : ''}`, { signal, timeoutMs: 180000 });
  },
  deleteAdminOrphanObjects(names) {
    return req('/api/admin/reconcile/delete', { method: 'POST', body: JSON.stringify({ names }) });
  },
  getAdminAccounts({ signal, page = 1, pageSize = 50, q } = {}) {
    const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (q) qs.set('q', q);
    return req(`/api/admin/accounts?${qs.toString()}`, { signal });
  },
  patchAdminAccount(address, role) {
    return req(`/api/admin/accounts/${encodeURIComponent(address)}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
  },
  getAdminLogs({ signal, page = 1, pageSize = 50, address, action, path, from, to } = {}) {
    const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (address) qs.set('address', address);
    if (action) qs.set('action', action);
    if (path) qs.set('path', path);
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    return req(`/api/admin/logs?${qs.toString()}`, { signal });
  },

  // Merkle DOI proofs
  getMerkleRoot(options) {
    return req('/api/merkle/root', options);
  },
  checkMerkleExists(doi) {
    return req(`/api/merkle/exists?doi=${encodeURIComponent(doi)}`);
  },
  rebuildMerkleTree() {
    return req('/api/merkle/rebuild', { method: 'POST' });
  },
};
