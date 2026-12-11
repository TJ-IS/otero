import '@fontsource-variable/geist';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/noto-serif-sc/chinese-simplified-400.css';
import '@fontsource/noto-serif-sc/chinese-simplified-600.css';
import 'katex/dist/katex.min.css';
import './workbench.css';
import './site.css';
import { headers } from 'next/headers';
import InitColorSchemeScript from '@mui/material/InitColorSchemeScript';
import { Theme } from '@/components/theme';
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
      <body>
        <InitColorSchemeScript attribute="data-mui-color-scheme" defaultMode="system" />
        <Theme>
          <AppProviders locale={locale}>
            <AppShell>{children}</AppShell>
          </AppProviders>
        </Theme>
      </body>
    </html>
  );
}
