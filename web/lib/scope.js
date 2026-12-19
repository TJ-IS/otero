export const SCOPE_COOKIE = 'otero-scope';
export const EDITOR_HINT_COOKIE = 'otero-editor';
export const DEFAULT_SCOPE = 'ais';

export function scopedHref(href, code) {
  if (!href?.startsWith('/') || /^\/(?:\/|api\/|assets\/|\.well-known\/|health\b)/.test(href))
    return href;
  const url = new URL(href, 'https://otero.local');
  if (!url.searchParams.has('scope')) url.searchParams.set('scope', code);
  return url.pathname + url.search + url.hash;
}

export function scopeLabel(scope, t) {
  if (scope.code === 'ais') return 'AIS Basket';
  if (scope.code === 'all' || scope.code === 'maintenance') return t(`common:scope.${scope.code}`);
  return scope.code.toUpperCase();
}
