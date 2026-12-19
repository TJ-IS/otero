import { data, Outlet, redirect } from 'react-router';
import { localeCookieHeader, requestLocale, SUPPORTED_LOCALES } from '@/lib/locales';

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

export function loader({ request, params }) {
  const url = new URL(request.url);
  const requested = params.locale;
  const locale = requestLocale(request);
  const headers = { 'Set-Cookie': localeCookieHeader(locale) };

  if (requested === 'workbench') {
    if (url.pathname === '/workbench') {
      return redirect(`/${locale}/library${url.search}`, { status: 308, headers });
    }
    const match = WORKBENCH_ROUTES.find(
      ([prefix]) => url.pathname === prefix || url.pathname.startsWith(`${prefix}/`),
    );
    const targetPath = match ? `${match[1]}${url.pathname.slice(match[0].length)}` : '/library';
    return redirect(`/${locale}${targetPath}${url.search}`, { status: 308, headers });
  }

  if (!SUPPORTED_LOCALES.includes(requested)) {
    return redirect(`/${locale}${url.pathname}${url.search}`, { status: 307, headers });
  }
  return data({ locale }, { headers });
}

export default function LocaleLayout() {
  return <Outlet />;
}
