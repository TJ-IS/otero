#!/usr/bin/env node
/**
 * 契约快照抓取器 (Phase 0.2)
 *
 * 对 /api/open/v1 的每个端点用一组固定参数请求服务，把
 * status / content-type / body 落盘成 golden 文件。
 *
 * Go 版实现的验收标准就是：同一组请求必须产出 byte-identical 的 body。
 *
 * 用法：
 *   node scripts/capture-contract.mjs --base http://127.0.0.1:3100 --out contract/golden
 *
 * 注意：快照会包含时间戳类字段（如 stats 的生成时间），这些在比对时会被
 * 归一化（见 normalize()），否则每次运行都会 diff。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
function arg(name, fallback) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

const BASE = arg('base', 'http://127.0.0.1:3100').replace(/\/$/, '');
const OUT = path.resolve(arg('out', 'contract/golden'));
// Optional admin Bearer token: internal endpoints and editor-only fields (the
// 待归档 bucket) only appear when authenticated.
const TOKEN = arg('token', process.env.OTERO_ADMIN_TOKEN || '');

/**
 * 参数矩阵。每一项必须覆盖：
 *  - 空结果 / 单页 / 满页 pageSize=100
 *  - 各筛选器单独与组合（journal, journals, year, yearFrom, yearTo, type）
 *  - 排序与分页边界
 *  - 导出格式
 *  - 404 路径
 */
const CASES = [
  // ---- 基础与清单 ----
  { id: 'journals', path: '/api/open/v1/journals' },

  // ---- 文章列表：分页边界 ----
  { id: 'articles-default', path: '/api/open/v1/articles' },
  { id: 'articles-page1-size20', path: '/api/open/v1/articles?page=1&pageSize=20' },
  { id: 'articles-page2-size20', path: '/api/open/v1/articles?page=2&pageSize=20' },
  { id: 'articles-page1-size100', path: '/api/open/v1/articles?page=1&pageSize=100' },
  { id: 'articles-size-over-cap', path: '/api/open/v1/articles?pageSize=500' },
  { id: 'articles-page-beyond-end', path: '/api/open/v1/articles?page=99999&pageSize=20' },
  { id: 'articles-page-zero', path: '/api/open/v1/articles?page=0&pageSize=20' },
  { id: 'articles-page-negative', path: '/api/open/v1/articles?page=-1&pageSize=20' },
  { id: 'articles-size-zero', path: '/api/open/v1/articles?pageSize=0' },

  // ---- 文章列表：单筛选器 ----
  { id: 'articles-journal-misq', path: '/api/open/v1/articles?journal=MIS%20Quarterly' },
  {
    id: 'articles-journal-isr',
    path: '/api/open/v1/articles?journal=Information%20Systems%20Research',
  },
  {
    id: 'articles-journal-unknown',
    path: '/api/open/v1/articles?journal=Not%20A%20Real%20Journal',
  },
  {
    id: 'articles-journals-multi',
    path: '/api/open/v1/articles?journals=MIS%20Quarterly,Information%20Systems%20Research',
  },
  { id: 'articles-year-2020', path: '/api/open/v1/articles?year=2020' },
  { id: 'articles-year-none', path: '/api/open/v1/articles?year=1901' },
  { id: 'articles-year-range', path: '/api/open/v1/articles?yearFrom=2015&yearTo=2018' },
  { id: 'articles-year-from-only', path: '/api/open/v1/articles?yearFrom=2022' },
  { id: 'articles-year-to-only', path: '/api/open/v1/articles?yearTo=1995' },
  { id: 'articles-type-journalArticle', path: '/api/open/v1/articles?type=journalArticle' },

  // ---- 文章列表：组合筛选器 ----
  { id: 'articles-journal-year', path: '/api/open/v1/articles?journal=MIS%20Quarterly&year=2019' },
  {
    id: 'articles-journal-range-type',
    path: '/api/open/v1/articles?journal=MIS%20Quarterly&yearFrom=2010&yearTo=2015&type=journalArticle',
  },
  {
    id: 'articles-journals-range-page',
    path: '/api/open/v1/articles?journals=Information%20Systems%20Research&yearFrom=2000&yearTo=2005&page=2&pageSize=10',
  },

  // ---- 文章列表：搜索 ----
  { id: 'articles-q-blockchain', path: '/api/open/v1/articles?q=blockchain' },
  { id: 'articles-q-none', path: '/api/open/v1/articles?q=zzzznotfoundzzzz' },
  {
    id: 'articles-q-and-filter',
    path: '/api/open/v1/articles?q=algorithm&journal=MIS%20Quarterly',
  },
  {
    id: 'articles-q-special-chars',
    path: '/api/open/v1/articles?q=%22exact%20phrase%22%20%26%20more',
  },

  // ---- 导出 ----
  { id: 'articles-export-bibtex', path: '/api/open/v1/articles/export?format=bibtex&pageSize=5' },
  { id: 'articles-export-ris', path: '/api/open/v1/articles/export?format=ris&pageSize=5' },
  { id: 'articles-export-default', path: '/api/open/v1/articles/export?pageSize=5' },
  { id: 'articles-export-bad-format', path: '/api/open/v1/articles/export?format=docx' },

  // ---- 分面与统计 ----
  { id: 'facets-default', path: '/api/open/v1/facets' },
  { id: 'facets-q', path: '/api/open/v1/facets?q=blockchain' },
  { id: 'facets-journal', path: '/api/open/v1/facets?journal=MIS%20Quarterly' },
  { id: 'facets-range', path: '/api/open/v1/facets?yearFrom=2010&yearTo=2020' },
  { id: 'stats-overview', path: '/api/open/v1/stats/overview' },
  { id: 'stats-timeline', path: '/api/open/v1/stats/timeline' },
  { id: 'stats-timeline-journal', path: '/api/open/v1/stats/timeline?journal=MIS%20Quarterly' },
  { id: 'stats-timeline-range', path: '/api/open/v1/stats/timeline?yearFrom=2010&yearTo=2015' },

  // ---- 作者 ----
  { id: 'authors-default', path: '/api/open/v1/authors' },
  { id: 'authors-page2', path: '/api/open/v1/authors?page=2&pageSize=10' },
  { id: 'authors-q', path: '/api/open/v1/authors?q=smith' },

  // ---- 搜索 ----
  { id: 'search-q', path: '/api/open/v1/search?q=blockchain' },
  { id: 'search-q-none', path: '/api/open/v1/search?q=zzzznotfoundzzzz' },
  { id: 'search-empty-q', path: '/api/open/v1/search?q=' },

  // ---- 单条详情与资源（用稳定 key，抓到后由比对器统一处理 404）----
  { id: 'item-by-key-known', path: '/api/open/v1/items/UNKNOWNKEY' },
  { id: 'item-by-doi-known', path: '/api/open/v1/items/by-doi?doi=10.1007/s11747-018-0617-2' },
  { id: 'item-markdown-404', path: '/api/open/v1/items/UNKNOWNKEY/markdown' },
  { id: 'item-pdfurl-404', path: '/api/open/v1/items/UNKNOWNKEY/pdf-url' },
  { id: 'item-structure-404', path: '/api/open/v1/items/UNKNOWNKEY/structure' },
  { id: 'item-export-404', path: '/api/open/v1/items/UNKNOWNKEY/export' },

  // ---- 元数据端点 ----
  { id: 'skill-md', path: '/api/open/v1/SKILL.md' },
  { id: 'wellknown-skills', path: '/.well-known/agent-skills/otero-open-api/SKILL.md' },

  // ---- 内部只读 API（需要管理员 token）----
  { id: 'internal-journals-admin', path: '/api/journals', auth: true },
  { id: 'internal-journals-anon', path: '/api/journals' },
  { id: 'internal-items-page2', path: '/api/items?pageSize=2', auth: true },
  {
    id: 'internal-items-journal',
    path: '/api/items?journal=MIS%20Quarterly&pageSize=2',
    auth: true,
  },
  { id: 'internal-items-search', path: '/api/items?search=blockchain&pageSize=2', auth: true },
  { id: 'internal-items-anon', path: '/api/items?pageSize=2' },
  { id: 'internal-stats-overview', path: '/api/stats/overview', auth: true },
  { id: 'internal-stats-overview-anon', path: '/api/stats/overview' },
  { id: 'internal-stats-item-types', path: '/api/stats/item-types', auth: true },

  // ---- 错误处理 ----
  { id: 'error-unknown-path', path: '/api/open/v1/does-not-exist' },
  { id: 'error-method-not-allowed', path: '/api/open/v1/articles', method: 'POST' },
];

/** 归一化会随时间变化的字段，避免无意义 diff。 */
// SKILL.md embeds the request origin in its examples; normalise it so a Go
// server on a different port can be compared literally.
const ORIGIN_RE = /\bhttp:\/\/127\.0\.0\.1:\d+/g;

function normalize(text) {
  let out = text;
  out = out.replace(ORIGIN_RE, '<ORIGIN>');
  // ISO 时间戳 → 占位符
  out = out.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z?/g, '<TIMESTAMP>');
  out = out.replace(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/g, '<TIMESTAMP>');
  // sitemap lastmod
  out = out.replace(/<lastmod>[^<]*<\/lastmod>/g, '<lastmod><TIMESTAMP></lastmod>');
  // 生成的 ETag / 缓存标识
  out = out.replace(/"(etag|buildId|generatedAt)"\s*:\s*"[^"]*"/g, '"$1":"<VOLATILE>"');
  return out;
}

function slug(c) {
  return `${c.id}`;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const index = [];
  let failures = 0;

  for (const c of CASES) {
    if (c.auth && !TOKEN) continue;
    const url = `${BASE}${c.path}`;
    const method = c.method || 'GET';
    const headers = {};
    if (c.auth) headers.authorization = `Bearer ${TOKEN}`;
    let res, body;
    try {
      res = await fetch(url, { method, headers, redirect: 'manual' });
      body = await res.text();
    } catch (err) {
      console.error(`FAIL ${c.id}: ${err.message}`);
      failures++;
      continue;
    }

    const contentType = res.headers.get('content-type') || '';
    // 只对 JSON / text / xml 做归一化；二进制原样按 hash 记录
    // 导出端点返回 application/x-bibtex 与 application/x-research-info-systems，
    // 体积可达 21 MB，因此按 hash + 头部抽样比对，不存全量。
    const isText =
      /json|text|xml|javascript|bibtex|research-info/.test(contentType) || c.path.includes('.md');
    const norm = isText ? normalize(body, contentType) : body;

    const record = {
      id: c.id,
      method,
      path: c.path,
      status: res.status,
      contentType,
      bodySha256: crypto.createHash('sha256').update(norm).digest('hex'),
      bodyBytes: Buffer.byteLength(body),
    };

    const file = path.join(OUT, `${slug(c)}.golden`);
    const BIG = 1024 * 1024;
    let bodyBlock;
    if (isText && Buffer.byteLength(body) > BIG) {
      bodyBlock =
        `<large-text sha256=${record.bodySha256} bytes=${record.bodyBytes}>\n` +
        norm.slice(0, 4096);
    } else if (!isText) {
      bodyBlock = `<binary sha256=${record.bodySha256} bytes=${record.bodyBytes}>`;
    } else {
      bodyBlock = norm;
    }

    const payload = [
      `# id: ${c.id}`,
      `# method: ${method}`,
      `# path: ${c.path}`,
      `# status: ${res.status}`,
      `# content-type: ${contentType}`,
      `# body-bytes: ${record.bodyBytes}`,
      '# --- body ---',
      bodyBlock,
      '',
    ].join('\n');

    fs.writeFileSync(file, payload);
    index.push(record);
  }

  fs.writeFileSync(
    path.join(OUT, 'INDEX.json'),
    JSON.stringify({ base: BASE, cases: index }, null, 2),
  );
  console.log(`\n抓到 ${index.length}/${CASES.length} 个快照 → ${OUT}`);
  if (failures) {
    console.error(`失败 ${failures} 个`);
    process.exitCode = 1;
  }
}

main();
