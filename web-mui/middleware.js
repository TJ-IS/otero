import { DEFAULT_SCOPE, SCOPE_COOKIE } from './lib/scope.js';
import { NextResponse } from 'next/server';
import {
  LOCALE_COOKIE,
  SUPPORTED_LOCALES,
  localeFromRequest,
  shouldBypassLocale,
} from './lib/locales.js';

const WORKBENCH_ROUTES = [
  ['/workbench/library', '/library'],
  ['/workbench/journals', '/journals'],
  ['/workbench/search', '/search'],
  ['/workbench/dashboard', '/dashboard'],
  ['/workbench/admin', '/admin'],
  ['/workbench/docs', '/docs'],
  ['/workbench/items', '/items'],
  ['/workbench/authors', '/authors'],
];

export function middleware(request) {
  const { pathname, search } = request.nextUrl;

  if (shouldBypassLocale(pathname)) return NextResponse.next();

  const pathLocale = pathname.split('/').filter(Boolean)[0];
  const locale = SUPPORTED_LOCALES.includes(pathLocale) ? pathLocale : localeFromRequest(request);

  if (pathname === '/' || pathname === `/${locale}` || pathname === '/workbench') {
    const target = new URL(`/${locale}/library`, request.url);
    target.search = search;
    return NextResponse.redirect(target, pathname === '/workbench' ? 308 : 307);
  }

  if (pathname.startsWith('/workbench')) {
    const match = WORKBENCH_ROUTES.find(
      ([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    );
    const targetPath = match ? `${match[1]}${pathname.slice(match[0].length)}` : '/library';
    const target = new URL(`/${locale}${targetPath}`, request.url);
    target.search = search;
    return NextResponse.redirect(target, 308);
  }

  if (!/^\/(en|zh-CN)(\/|$)/.test(pathname)) {
    const target = new URL(`/${locale}${pathname}`, request.url);
    target.search = search;
    return NextResponse.redirect(target, 307);
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-otero-locale', locale);
  requestHeaders.set('x-otero-section', pathname.split('/')[2] || '');
  const preferred = request.cookies.get(SCOPE_COOKIE)?.value || DEFAULT_SCOPE;
  const requested = request.nextUrl.searchParams.get('scope') || preferred;
  requestHeaders.set(
    'x-otero-scope',
    /^[a-z][a-z0-9_-]*$/.test(requested) ? requested : DEFAULT_SCOPE,
  );
  requestHeaders.set(
    'x-otero-preferred-scope',
    /^[a-z][a-z0-9_-]*$/.test(preferred) ? preferred : DEFAULT_SCOPE,
  );
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.cookies.set(LOCALE_COOKIE, locale, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
  });
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|og.png|robots.txt|sitemap.xml|llms.txt).*)'],
};
