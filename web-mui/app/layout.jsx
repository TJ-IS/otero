import { dictionary } from '@/i18n/resources';
import './glass.css';
import { serverCatalog } from '@/lib/server-scope';
import { headers } from 'next/headers';
import { ThemeBootScript, ThemeProvider } from '@/components/theme-provider';
import { AppProviders } from '@/components/app-providers';
import { AppShell } from '@/components/app-shell';
import { normalizeLocale } from '@/lib/locales';
import { siteOrigin } from '@/lib/page-metadata';

export const metadata = {
  metadataBase: new URL(siteOrigin()),
  title: { default: 'Otero | Research Library', template: '%s | Otero' },
  description: 'Search articles and authors across AIS Basket, UTD24 and FT50 journals.',
  applicationName: 'Otero',
  openGraph: { siteName: 'Otero', images: ['/og.png'] },
};

export default async function RootLayout({ children }) {
  const requestHeaders = await headers();
  const locale = normalizeLocale(requestHeaders.get('x-otero-locale'));

  const [catalog, messages] = await Promise.all([
    serverCatalog(),
    dictionary(locale, requestHeaders.get('x-otero-section')),
  ]);
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <ThemeBootScript />
      </head>
      <body>
        <ThemeProvider>
          <AppProviders
            locale={locale}
            catalog={catalog}
            messages={messages}
            initialScope={requestHeaders.get('x-otero-preferred-scope') || 'ais'}
          >
            <AppShell>{children}</AppShell>
          </AppProviders>
        </ThemeProvider>
      </body>
    </html>
  );
}
