#!/usr/bin/env node
// Examples and measurement protocol in docs/search-performance.md.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    base: { type: 'string', default: 'http://127.0.0.1:8090' },
    scope: { type: 'string', default: 'all' },
    queries: { type: 'string', default: 'all' },
    concurrency: { type: 'string', default: '1' },
    repeat: { type: 'string', default: '1' },
    warmup: { type: 'string', default: '0' },
    out: { type: 'string', default: 'search-benchmark' },
    compare: { type: 'string' },
    sets: { type: 'boolean' },
  },
});
const concurrency = Number(values.concurrency);
const repeat = Number(values.repeat);
const warmup = Number(values.warmup);
for (const n of [concurrency, repeat, warmup + 1]) {
  if (!Number.isSafeInteger(n) || n < 1) throw new Error('Invalid benchmark counts');
}
const root = new URL('/api/open/v1/', values.base);
const scope = values.scope;
await mkdir(dirname(values.out), { recursive: true });
async function get(path, params = {}) {
  const url = new URL(path, root);
  url.search = new URLSearchParams({ ...params, scope });
  const response = await fetch(url, { signal: AbortSignal.timeout(60000), redirect: 'error' });
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response.json();
}
const scopes = await get('scopes');
const edition = scopes.scopes.find((entry) => entry.code === scope);
if (!edition) throw new Error(`Unknown scope ${scope}`);
const journals = (await get('journals')).journals;
const queries = JSON.parse(await readFile(new URL('./search-queries.json', import.meta.url)));
let cases = queries;
if (values.queries === 'core') {
  cases = queries.filter((entry) => entry.core);
} else if (values.queries !== 'all') {
  const selected = new Set(values.queries.split(','));
  cases = queries.filter((entry) => selected.has(entry.id));
  if (cases.length !== selected.size) throw new Error('Unknown query ID');
}
const reference = values.compare && JSON.parse(await readFile(values.compare));
if (
  reference &&
  (reference.scope !== scope ||
    reference.version !== edition.version ||
    reference.concurrency !== concurrency ||
    reference.repeat !== repeat ||
    reference.warmup !== warmup)
) {
  throw new Error('Comparison requires the same scope, edition and measurement settings');
}

async function runBatch(count, request) {
  const results = [];
  let next = 0;
  async function worker() {
    while (next < count) {
      const index = next++;
      const start = performance.now();
      try {
        const result = await request();
        results[index] = { ms: performance.now() - start, ...result };
      } catch (err) {
        results[index] = { ms: performance.now() - start, error: err.message };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(count, concurrency) }, worker));
  return results;
}

async function collectKeys(params, total) {
  const keys = [];
  let page = 1;
  do {
    const data = await get('articles', { ...params, pageSize: 100, page });
    if (total !== data.total || (!data.items.length && keys.length < total))
      throw new Error('Unstable result count');
    keys.push(...data.items.map((item) => item.key));
    page++;
  } while (keys.length < total);
  if (keys.some((key) => !key) || new Set(keys).size !== total || keys.length !== total)
    throw new Error('Missing or duplicate keys');
  return keys.sort();
}

const report = { scope, version: edition.version, concurrency, repeat, warmup, cases: [] };
const columns = [
  'id',
  'total',
  'p50',
  'p95',
  'max',
  'errorRate',
  'rank',
  'deltaTotal',
  'added',
  'removed',
];
const csv = [columns.join(',')];
for (const { id, path = 'articles', params, target } of cases) {
  if (params.journal && !journals.some((entry) => entry.name === params.journal)) {
    throw new Error(`Journal outside ${scope} in ${id}`);
  }
  async function request() {
    const data = await get(path, params);
    const articles = data.articles ?? data;
    const total =
      articles.total ??
      data.types?.reduce((n, type) => n + type.count, 0) ??
      (data.item ? 1 : data.totalItems);
    if (!Number.isInteger(total)) throw new Error(`Unexpected response for ${id}`);
    const result = { total };
    if (target) {
      result.rank =
        articles.items.findIndex(
          (item) =>
            item.fields.DOI?.trim()
              .toLowerCase()
              .replace(/^https?:\/\/(dx\.)?doi\.org\//, '') === target,
        ) + 1;
    }
    return result;
  }
  const preflight = await runBatch(warmup, request);
  const samples = await runBatch(repeat, request);
  const successful = samples.filter((s) => !s.error);
  const times = successful.map((s) => s.ms).sort((a, b) => a - b);
  const percentile = (q) =>
    times.length ? Number(times[Math.ceil(times.length * q) - 1].toFixed(2)) : null;
  const { total, rank } = successful[0] ?? {};
  const row = {
    id,
    path,
    params,
    target,
    total,
    rank,
    p50: percentile(0.5),
    p95: percentile(0.95),
    max: percentile(1),
    errorRate: 1 - successful.length / repeat,
    samples,
  };
  if (
    row.errorRate ||
    preflight.some((s) => s.error) ||
    successful.some((s) => s.total !== total || s.rank !== rank)
  )
    process.exitCode = 1;
  const previous = reference?.cases.find((entry) => entry.id === id);
  if (
    reference &&
    (!previous ||
      previous.errorRate ||
      previous.path !== path ||
      previous.target !== target ||
      JSON.stringify(previous.params) !== JSON.stringify(params))
  )
    throw new Error(`Incompatible reference for ${id}`);
  if (previous) row.deltaTotal = total - previous.total;
  if (values.sets && successful.length && (path === 'articles' || path === 'search') && params.q) {
    row.keys = await collectKeys(params, total);
    if (previous) {
      if (!previous.keys) throw new Error('Run the reference with --sets first');
      const before = new Set(previous.keys);
      const after = new Set(row.keys);
      row.addedKeys = row.keys.filter((key) => !before.has(key));
      row.removedKeys = previous.keys.filter((key) => !after.has(key));
      row.added = row.addedKeys.length;
      row.removed = row.removedKeys.length;
      if (row.removed) process.exitCode = 1;
    }
  }
  report.cases.push(row);
  const line = columns.map((field) => row[field]).join(',');
  console.log(line);
  csv.push(line);
}
const known = report.cases.filter((row) => row.target);
if (known.length) {
  report.hitAt1 = known.filter((row) => row.rank === 1).length / known.length;
  report.mrrAt10 =
    known.reduce((sum, row) => sum + (row.rank && row.rank <= 10 ? 1 / row.rank : 0), 0) /
    known.length;
  console.log({ hitAt1: report.hitAt1, mrrAt10: report.mrrAt10 });
}
await writeFile(`${values.out}.json`, JSON.stringify(report, null, 2) + '\n');
await writeFile(`${values.out}.csv`, csv.join('\n') + '\n');
