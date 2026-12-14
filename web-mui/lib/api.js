const openPath = '/api/open/v1';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function queryString(params = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== '') query.set(key, String(value));
  }
  return query.size ? `?${query}` : '';
}

export function openURL(path, params) {
  return `${openPath}${path}${queryString(params)}`;
}

export async function getOpen(path, params, { optional = false, text = false } = {}) {
  const origin = process.env.OTERO_GO_ORIGIN || 'http://127.0.0.1:8090';
  const response = await fetch(`${origin}${openURL(path, params)}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  if (optional && response.status === 404) return null;
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(response.status, body?.error || 'The library could not respond.');
  }
  return text ? response.text() : response.json();
}

export function itemPath(key) {
  return `/items/${encodeURIComponent(key)}`;
}

export function readFilters(values) {
  const param = (name) => (typeof values[name] === 'string' ? values[name].trim() : '');
  const year = (name) => (/^\d{4}$/.test(param(name)) ? param(name) : '');
  return {
    q: param('q'),
    journal: param('journal'),
    ...(year('year')
      ? { year: year('year') }
      : { yearFrom: year('yearFrom'), yearTo: year('yearTo') }),
    page: Math.min(1_000_000, Math.max(1, Number.parseInt(param('page'), 10) || 1)),
  };
}
