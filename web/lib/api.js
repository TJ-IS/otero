const openPath = '/api/open/v1';
const SCOPE_CACHE_MS = 120_000;

let scopeCache = null;
let scopeRequest = null;

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function queryString(params = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== '') query.set(key, String(value));
  }
  return query.size ? `?${query}` : '';
}

export function openURL(path, params) {
  return `${openPath}${path}${queryString(params)}`;
}

export async function getOpen(
  path,
  params,
  { optional = false, text = false, headers, withTimestamp = false } = {},
) {
  const cacheable = path === '/scopes' && !headers && !text && !withTimestamp;
  if (cacheable && scopeCache?.expires > Date.now()) return scopeCache.value;
  if (cacheable && scopeRequest) return scopeRequest;

  const origin = process.env.OTERO_GO_ORIGIN || 'http://127.0.0.1:8090';
  const read = (async () => {
    const response = await fetch(`${origin}${openURL(path, params)}`, {
      cache: 'no-store',
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (optional && response.status === 404) return null;
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new ApiError(response.status, body?.error || 'The library could not respond.');
    }
    if (withTimestamp)
      return {
        value: await response.json(),
        generatedAt: Date.parse(response.headers.get('X-Stats-Generated-At')) || Date.now(),
      };
    return text ? response.text() : response.json();
  })();

  if (!cacheable) return read;
  scopeRequest = read;
  try {
    const value = await read;
    if (value) scopeCache = { expires: Date.now() + SCOPE_CACHE_MS, value };
    return value;
  } finally {
    if (scopeRequest === read) scopeRequest = null;
  }
}

export function itemPath(key) {
  return `/items/${encodeURIComponent(key)}`;
}
