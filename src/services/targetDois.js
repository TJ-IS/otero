import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeDoi } from '../utils/doi.js';

const TARGET_PATH = join(dirname(fileURLToPath(import.meta.url)), '../../target_dois.txt');

const cached = new Map();

/** Case-insensitive key for set membership across target list and DB. */
export function doiCompareKey(doi) {
  const n = normalizeDoi(doi);
  return n ? n.toLowerCase() : null;
}

/** A target list belongs to one scope. The bundled inventory covers AIS. */
export function getTargetDoiKeys(scope = 'ais') {
  const path =
    process.env[`OTERO_TARGET_DOIS_PATH_${scope.toUpperCase()}`] ||
    (scope === 'ais' && (process.env.OTERO_TARGET_DOIS_PATH || TARGET_PATH));
  if (!path || !existsSync(path)) return new Set();
  if (cached.has(path)) return cached.get(path);
  const keys = new Set();
  const text = readFileSync(path, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const key = doiCompareKey(line);
    if (key) keys.add(key);
  }
  cached.set(path, keys);
  return keys;
}
