import '@fontsource-variable/geist';
import '@fontsource/instrument-serif/latin-400.css';
import 'katex/dist/katex.min.css';
import './site.css';
import { Theme } from '../components/theme';
import { SiteChrome } from '../components/site-chrome';
import { workbenchEnabled } from '../lib/workbench';

export const metadata = {
  metadataBase: new URL(process.env.PUBLIC_BASE_URL || 'https://ais-basket.xyz'),
  title: { default: 'Otero | AIS Basket Research Library', template: '%s | Otero' },
  description: 'Search articles and authors across the AIS Senior Scholars’ Basket of Journals.',
  openGraph: { siteName: 'Otero', images: ['/og.png'] },
};

export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>
        <Theme>
          <SiteChrome workbench={workbenchEnabled()}>{children}</SiteChrome>
        </Theme>
      </body>
    </html>
  );
}
