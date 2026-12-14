import './glass.css';
import 'katex/dist/katex.min.css';
import { headers } from 'next/headers';
import { ThemeBootScript, ThemeProvider } from '@/components/theme-provider';
import { AppProviders } from '@/components/app-providers';
import { AppShell } from '@/components/app-shell';
import { normalizeLocale } from '@/lib/locales';
import { siteOrigin } from '@/lib/page-metadata';

export const metadata = {
  metadataBase: new URL(siteOrigin()),
  title: { default: 'Otero | AIS Basket Research Library', template: '%s | Otero' },
  description: 'Search articles and authors across the AIS Senior Scholars’ Basket of Journals.',
  applicationName: 'Otero',
  openGraph: { siteName: 'Otero', images: ['/og.png'] },
};

export default async function RootLayout({ children }) {
  const requestHeaders = await headers();
  const locale = normalizeLocale(requestHeaders.get('x-otero-locale'));

  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <ThemeBootScript />
      </head>
      <body>
        <ThemeProvider>
          <AppProviders locale={locale}>
            <AppShell>{children}</AppShell>
          </AppProviders>
        </ThemeProvider>
      </body>
    </html>
  );
}
