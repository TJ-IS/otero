import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { buffer } from 'node:stream/consumers';
import { promisify } from 'node:util';
import { gunzipSync, inflateRawSync } from 'node:zlib';
import { config } from '../config.js';
import { isDbInitialized, queryOne } from '../db/connection.js';
import { getS3Client } from './s3Client.js';
import { readStoredFile, resolveStoredPath, useS3 } from './storageService.js';

// Both workers use the same archiver, version check, and atomic FTS update.
export async function publishExtraction(row, dir, markdown) {
  const root = config.projectRoot;
  const binary = path.resolve(process.env.OTERO_GO_BIN || path.join(root, 'otero-go'));
  const source = !process.env.OTERO_GO_BIN && !fs.existsSync(binary);
  const args = [
    'archive',
    'publish',
    '--apply',
    '--key',
    row.itemKey,
    '--batch',
    row.mineruBatchId,
    '--dir',
    dir,
    '--markdown',
    markdown,
  ];
  const s3 = config.storage.s3;
  await promisify(execFile)(
    source ? 'go' : binary,
    source ? ['run', './cmd/otero', ...args] : args,
    {
      cwd: source ? path.join(root, 'server') : root,
      env: {
        ...process.env,
        DATABASE_URL: config.databaseUrl,
        STORAGE_TYPE: config.storage.type,
        OTERO_STORAGE_DIR: path.resolve(config.storageDir),
        S3_ENDPOINT: s3.endpoint,
        S3_PORT: String(s3.port),
        S3_USE_SSL: String(s3.useSSL),
        S3_REGION: s3.region,
        S3_ACCESS_KEY: s3.accessKey,
        S3_SECRET_KEY: s3.secretKey,
        S3_BUCKET: s3.bucket,
      },
    },
  );
}

function renderSpans(spans) {
  return spans
    .map(({ type, content }) => {
      if (type === 'equation_inline') return `$${content}$ `;
      if (type !== 'text') throw new Error('Unknown MinerU inline type');
      return content.replace(/(?<!\\)[*_$`]|^[-+#](?= )/gu, '\\$&');
    })
    .join('')
    .trim();
}

function captionLines(spans) {
  const lines = [];
  let start = 0;
  for (let i = 1; i <= spans.length; i++) {
    if (i === spans.length || (spans[i - 1].type === 'text' && spans[i].type === 'text')) {
      lines.push(renderSpans(spans.slice(start, i)));
      start = i;
    }
  }
  return lines;
}

// Mirrors server/internal/fulltext/blocks.go. A reference list is one block.
export function projectV2(pages) {
  const types = {
    title: 'text',
    paragraph: 'text',
    page_header: 'header',
    page_footer: 'footer',
    page_aside_text: 'aside_text',
  };
  return pages.flatMap((page, page_idx) =>
    page.map(({ type, bbox, content: c }) => {
      const b = { type: types[type] ?? type, page_idx, bbox };
      if (type === 'equation_interline') {
        b.type = 'equation';
        b.text = `$$\n${c.math_content}\n$$`;
        b.text_format = c.math_type;
      } else if (type === 'list') {
        const items = c.list_items.map((item) => renderSpans(item.item_content));
        if (c.list_type === 'reference_list') {
          b.type = 'ref_text';
          b.text = items.join('\n');
        } else {
          b.sub_type = c.list_type;
          b.list_items = items;
        }
      } else if (['table', 'image', 'chart'].includes(type)) {
        const image = c.image_source?.path;
        b.img_path = image === 'images/' ? '' : image || '';
        for (const field of [`${type}_caption`, `${type}_footnote`])
          b[field] = captionLines(c[field] || []);
        if (type === 'table') b.table_body = c.html;
        else b.content = c.content;
      } else {
        if (type === 'title') b.text_level = c.level;
        const spans = c[`${type}_content`];
        if (spans) b.text = renderSpans(spans);
        else b.content = c;
      }
      return b;
    }),
  );
}

export function decodeBlocks(name, data) {
  const parsed = JSON.parse(data.toString('utf8'));
  if (!Array.isArray(parsed)) throw new Error('Invalid MinerU list');
  return name.endsWith('content_list_v2.json') ? projectV2(parsed) : parsed;
}

function checked(entry, data) {
  if (
    data.length !== entry.size ||
    createHash('sha256').update(data).digest('hex') !== entry.sha256
  )
    throw new Error('MinerU checksum mismatch');
  return data;
}

async function member(archive, entry) {
  const { offset, length, size } = entry;
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isSafeInteger(length) ||
    length < 0 ||
    length > 256 * 1024 * 1024 ||
    size < 0 ||
    size > 64 * 1024 * 1024
  )
    throw new Error('Invalid archive member');
  if (length === 0) return checked(entry, Buffer.alloc(0));
  const stream = useS3()
    ? await getS3Client().getPartialObject(config.storage.s3.bucket, archive, offset, length)
    : fs.createReadStream(resolveStoredPath(archive), { start: offset, end: offset + length - 1 });
  const data = await buffer(stream);
  if (data.length !== length) throw new Error('Truncated archive member');
  return checked(entry, entry.deflate ? inflateRawSync(data, { maxOutputLength: size + 1 }) : data);
}

export async function storedText(key, field) {
  if (!isDbInitialized()) return null;
  const row = await queryOne(
    `SELECT c.manifest->>$2 AS name, c."archivePath",f."assetDir",
    c.manifest->'files'->(c.manifest->>$2) AS entry,
    CASE WHEN $2='markdown' THEN c."markdownGzip" ELSE coalesce(c."v1Gzip",c."v2Gzip") END AS data
    FROM items i JOIN "itemFullTextContent" c USING("itemID") JOIN "itemFullText" f USING("itemID")
    WHERE i.key=$1 AND c.active AND f.state='done'`,
    [key, field],
  );
  if (!row?.name) return row;
  const { name, entry, archivePath, assetDir } = row;
  try {
    return {
      name,
      data: checked(entry, gunzipSync(row.data, { maxOutputLength: entry.size + 1 })),
    };
  } catch {
    const data = archivePath
      ? await member(archivePath, entry)
      : checked(entry, await readStoredFile(`${assetDir}/${name}`));
    return { name, data };
  }
}

// null means the document is still loose. A missing entry in a migrated
// document must never fall back to stale objects from an older generation.
export async function archivedAsset(key, name) {
  const row = await queryOne(
    `SELECT c."archivePath", COALESCE(c.manifest->>'legacyList'=$2,false) AS project,
    c.manifest->'files'->(CASE WHEN c.manifest->>'legacyList'=$2 THEN c.manifest->>'structure' ELSE $2 END) AS entry
    FROM items i JOIN "itemFullTextContent" c USING("itemID") WHERE i.key=$1 AND c.active AND c."archivePath" IS NOT NULL`,
    [key, name],
  );
  if (!row) return null;
  if (!row.entry) return { data: null };
  const raw = await member(row.archivePath, row.entry);
  return { data: row.project ? Buffer.from(JSON.stringify(projectV2(JSON.parse(raw)))) : raw };
}
