import {
  data,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLoaderData,
  useLocation,
} from 'react-router';
import { ThemeBootScript, ThemeProvider } from '@/components/theme-provider';
import { AppProviders } from '@/components/app-providers';
import { AppShell } from '@/components/app-shell';
import { dictionary } from '@/i18n/resources';
import {
  DEFAULT_LOCALE,
  localeCookieHeader,
  localeFromPathname,
  requestLocale,
  shouldBypassLocale,
  stripLocale,
} from '@/lib/locales';
import { rootMetaTags } from '@/lib/page-metadata';
import { allowPrivateShell, preferredScope, serverCatalog } from '@/lib/server-scope';
import favicon from './favicon.ico?url';
import './glass.css';

export function meta() {
  return rootMetaTags();
}

export function links() {
  return [{ rel: 'icon', href: favicon }];
}

export async function loader({ request }) {
  const url = new URL(request.url);
  if (shouldBypassLocale(url.pathname)) {
    return data({ locale: DEFAULT_LOCALE, catalog: [], messages: null, initialScope: 'ais' });
  }
  const locale = requestLocale(request);
  const section = stripLocale(url.pathname).split('/')[1] || '';
  const initialScope = preferredScope(request);
  const [catalog, messages] = await Promise.all([serverCatalog(), dictionary(locale, section)]);
  return data(
    {
      locale,
      catalog,
      messages,
      initialScope,
      privateShell: allowPrivateShell(request, initialScope),
    },
    {
      headers: {
        'Set-Cookie': localeCookieHeader(locale),
        'Cache-Control': 'private, no-store',
      },
    },
  );
}

export function shouldRevalidate({ currentUrl, nextUrl, defaultShouldRevalidate }) {
  const currentLocale = localeFromPathname(currentUrl.pathname);
  const nextLocale = localeFromPathname(nextUrl.pathname);
  if (currentLocale && nextLocale && currentLocale === nextLocale) return false;
  return defaultShouldRevalidate;
}

export function Layout({ children }) {
  const locale = localeFromPathname(useLocation().pathname) || DEFAULT_LOCALE;
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <ThemeBootScript />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  const { locale, messages, catalog, initialScope } = useLoaderData();
  return (
    <ThemeProvider>
      <AppProviders
        locale={locale}
        catalog={catalog}
        messages={messages}
        initialScope={initialScope}
      >
        <AppShell>
          <Outlet />
        </AppShell>
      </AppProviders>
    </ThemeProvider>
  );
}

export function ErrorBoundary() {
  return (
    <main className="page">
      <p>Otero could not load this page. Please try again.</p>
    </main>
  );
}
