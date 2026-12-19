export const SUPPORTED_LOCALES = ['en', 'zh-CN'];
export const DEFAULT_LOCALE = 'en';
export const LOCALE_COOKIE = 'NEXT_LOCALE';

export function normalizeLocale(value) {
  if (!value) return DEFAULT_LOCALE;
  const lower = String(value).toLowerCase();
  if (lower === 'zh' || lower.startsWith('zh-')) return 'zh-CN';
  if (lower.startsWith('en')) return 'en';
  return SUPPORTED_LOCALES.includes(value) ? value : DEFAULT_LOCALE;
}

export function localeFromPathname(pathname) {
  const first = String(pathname || '/')
    .split('?')[0]
    .split('/')
    .filter(Boolean)[0];
  return SUPPORTED_LOCALES.includes(first) ? first : null;
}

export function stripLocale(pathname) {
  const path = String(pathname || '/');
  const locale = localeFromPathname(path);
  if (!locale) return path || '/';
  const rest = path.replace(new RegExp(`^/${locale}(?=/|$)`), '');
  return rest || '/';
}

export function cookieValue(header, name) {
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0 || part.slice(0, index).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      return part.slice(index + 1).trim();
    }
  }
  return null;
}

export function localeFromRequest(request) {
  const cookie =
    request?.cookies?.get?.(LOCALE_COOKIE)?.value ||
    cookieValue(request?.headers?.get?.('cookie'), LOCALE_COOKIE);
  if (cookie) return normalizeLocale(cookie);
  const accept = request?.headers?.get?.('accept-language') || '';
  const preferred = accept
    .split(',')
    .map((part) => part.trim().split(';')[0])
    .find((lang) => /^(en|zh)(-|$)/i.test(lang));
  return normalizeLocale(preferred);
}

export function requestLocale(request) {
  const pathname = new URL(request.url).pathname;
  const pathLocale = localeFromPathname(pathname);
  return pathLocale && SUPPORTED_LOCALES.includes(pathLocale)
    ? pathLocale
    : localeFromRequest(request);
}

export function localeCookieHeader(locale) {
  return `${LOCALE_COOKIE}=${normalizeLocale(locale)}; Path=/; Max-Age=31536000; SameSite=lax`;
}

const PASSTHROUGH_PREFIXES = [
  '/api',
  '/.well-known',
  '/assets',
  '/health',
  '/llms.txt',
  '/robots.txt',
  '/sitemap.xml',
  '/favicon.ico',
  '/og.png',
];

export function shouldBypassLocale(path) {
  return PASSTHROUGH_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}
