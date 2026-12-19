import { createHash } from 'node:crypto';

// A local port and generated timestamps may vary between captures.
const ORIGIN_RE = /\bhttp:\/\/127\.0\.0\.1:\d+/g;

export function normalize(text) {
  let out = text;
  out = out.replace(ORIGIN_RE, '<ORIGIN>');
  out = out.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z?/g, '<TIMESTAMP>');
  out = out.replace(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/g, '<TIMESTAMP>');
  out = out.replace(/<lastmod>[^<]*<\/lastmod>/g, '<lastmod><TIMESTAMP></lastmod>');
  out = out.replace(/"(etag|buildId|generatedAt)"\s*:\s*"[^"]*"/g, '"$1":"<VOLATILE>"');
  return out;
}

export function digest(body) {
  return createHash('sha256').update(body).digest('hex');
}
