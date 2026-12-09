#!/usr/bin/env node
/**
 * 契约比对器 (Phase 0.2 / Phase 1–4 验收工具)
 *
 * 把目标服务的响应与 golden 快照逐条比对。
 * Go 实现必须让这个脚本 0 失败，否则不算完成。
 *
 * 用法：
 *   node scripts/verify-contract.mjs --base http://127.0.0.1:8080
 *   node scripts/verify-contract.mjs --base http://127.0.0.1:8080 --verbose
 *
 * 退出码：0 = 全部通过；1 = 有差异
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
function arg(name, fallback) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

const BASE = arg('base', 'http://127.0.0.1:8080').replace(/\/$/, '');
const GOLDEN = path.resolve(arg('golden', 'contract/golden'));
// Admin token: endpoints captured with auth need it, and without it the
// comparison would fail for the wrong reason (401 instead of a real diff).
const TOKEN = arg('token', process.env.OTERO_ADMIN_TOKEN || '');
const VERBOSE = args.includes('--verbose');
const MAX_DIFF_SHOWN = Number(arg('max-diff', '40'));

// The golden snapshots were captured against one origin; SKILL.md embeds that
// origin in its examples. Rewrite any local origin to a placeholder so a Go
// server on a different port can still be compared literally.
const ORIGIN_RE = /\bhttp:\/\/127\.0\.0\.1:\d+/g;

function normalize(text) {
  let out = text;
  out = out.replace(ORIGIN_RE, '<ORIGIN>');
  out = out.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z?/g, '<TIMESTAMP>');
  out = out.replace(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/g, '<TIMESTAMP>');
  out = out.replace(/<lastmod>[^<]*<\/lastmod>/g, '<lastmod><TIMESTAMP></lastmod>');
  out = out.replace(/"(etag|buildId|generatedAt)"\s*:\s*"[^"]*"/g, '"$1":"<VOLATILE>"');
  return out;
}

/** 解析 .golden 文件为 { meta, body } */
function parseGolden(text) {
  const lines = text.split('\n');
  const meta = {};
  let i = 0;
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (line === '# --- body ---') {
      i++;
      break;
    }
    const m = line.match(/^# ([a-z-]+): (.*)$/);
    if (m) meta[m[1]] = m[2];
  }
  // 去掉文件末尾的换行，避免与「响应体本身不含尾部换行」产生伪差异。
  return { meta, body: lines.slice(i).join('\n').replace(/\n+$/, '') };
}

/** 输出首个差异位置的上下文，便于定位 */
function showDiff(expected, actual) {
  const e = expected.split('\n');
  const a = actual.split('\n');
  for (let i = 0; i < Math.max(e.length, a.length); i++) {
    if (e[i] !== a[i]) {
      return {
        line: i + 1,
        expected: (e[i] ?? '<EOF>').slice(0, 300),
        actual: (a[i] ?? '<EOF>').slice(0, 300),
      };
    }
  }
  return null;
}

async function main() {
  const files = fs
    .readdirSync(GOLDEN)
    .filter((f) => f.endsWith('.golden'))
    .sort();

  if (!files.length) {
    console.error(`没有找到 golden 文件：${GOLDEN}`);
    process.exit(1);
  }

  let pass = 0;
  let skipped = 0;
  const failures = [];

  for (const file of files) {
    const golden = parseGolden(fs.readFileSync(path.join(GOLDEN, file), 'utf8'));
    const { meta } = golden;
    const url = `${BASE}${meta.path}`;
    // Skip auth-only snapshots when no token was supplied, rather than
    // reporting them as failures.
    const needsAuth = (meta.id || '').startsWith('internal-') && !(meta.id || '').endsWith('-anon');
    if (needsAuth && !TOKEN) {
      skipped++;
      continue;
    }
    const headers = {};
    if (meta.path && needsAuth) headers.authorization = `Bearer ${TOKEN}`;

    let res, body;
    try {
      res = await fetch(url, { method: meta.method || 'GET', headers, redirect: 'manual' });
      body = await res.text();
    } catch (err) {
      failures.push({ file, reason: `请求失败: ${err.message}` });
      continue;
    }

    const problems = [];

    // 1) 状态码必须一致
    if (String(res.status) !== String(meta.status)) {
      problems.push(`状态码 ${res.status} != ${meta.status}`);
    }

    // 2) content-type 主类型必须一致（忽略 charset 差异）
    const actualCT = (res.headers.get('content-type') || '').split(';')[0].trim();
    const expectCT = (meta['content-type'] || '').split(';')[0].trim();
    if (actualCT !== expectCT) {
      problems.push(`content-type "${actualCT}" != "${expectCT}"`);
    }

    // 3) body 归一化后必须一致。超大响应只比 hash + 头部 4KB。
    const norm = normalize(body).replace(/\n+$/, '');
    const large = golden.body.match(/^<large-text sha256=([0-9a-f]+) bytes=(\d+)>\n([\s\S]*)$/);
    const binary = golden.body.match(/^<binary sha256=([0-9a-f]+) bytes=(\d+)>$/);

    if (large) {
      const [, wantSha, wantBytes, prefix] = large;
      const gotSha = crypto.createHash('sha256').update(norm).digest('hex');
      if (gotSha !== wantSha) {
        problems.push(`大响应 hash 不符（${gotSha.slice(0, 12)} != ${wantSha.slice(0, 12)}）`);
      }
      if (!norm.startsWith(prefix.slice(0, 512))) {
        problems.push('大响应前 512 字节不符');
      }
      if (problems.length) failures.push({ file, path: meta.path, reason: problems.join('; ') });
      else pass++;
      continue;
    }

    if (binary) {
      const gotSha = crypto.createHash('sha256').update(norm).digest('hex');
      if (gotSha !== binary[1]) problems.push('二进制 hash 不符');
      if (String(Buffer.byteLength(body)) !== binary[2]) problems.push('二进制长度不符');
      if (problems.length) failures.push({ file, path: meta.path, reason: problems.join('; ') });
      else pass++;
      continue;
    }

    if (norm !== golden.body) {
      const d = showDiff(golden.body, norm);
      problems.push(
        d
          ? `body 差异 @行${d.line}\n      期望: ${d.expected}\n      实际: ${d.actual}`
          : 'body 长度不同但逐行相同（尾部换行差异）'
      );
    }

    if (problems.length) {
      failures.push({ file, path: meta.path, reason: problems.join('; ') });
    } else {
      pass++;
      if (VERBOSE) console.log(`  ✓ ${meta.path}`);
    }
  }

  console.log('');
  const total = files.length - skipped;
  console.log(
    `契约比对：${pass}/${total} 通过，${failures.length} 失败` +
      (skipped ? `，${skipped} 跳过（需要 --token）` : '')
  );
  console.log(`目标: ${BASE}`);

  if (failures.length) {
    console.log('');
    for (const f of failures.slice(0, MAX_DIFF_SHOWN)) {
      console.log(`  ✗ ${f.file}`);
      if (f.path) console.log(`      ${f.path}`);
      console.log(`      ${f.reason}`);
    }
    if (failures.length > MAX_DIFF_SHOWN) {
      console.log(`  … 另有 ${failures.length - MAX_DIFF_SHOWN} 项未显示`);
    }
    process.exit(1);
  }
}

main();
