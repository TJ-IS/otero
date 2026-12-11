import Link from 'next/link';
import '@fontsource-variable/geist';
import '@fontsource/instrument-serif/latin-400.css';
import 'katex/dist/katex.min.css';
import './site.css';
import { Theme } from '../components/theme';
import { workbenchEnabled } from '../lib/workbench';
import { Navigation } from '../components/navigation';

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
          <a className="skip-link" href="#main">
            Skip to content
          </a>
          <Navigation workbench={workbenchEnabled()} />
          <main className="shell site-main" id="main" tabIndex={-1}>
            {children}
          </main>
          <footer className="shell site-footer">
            <Link href="/" className="wordmark">
              Otero
            </Link>
            <span>AIS Senior Scholars’ Basket of Journals</span>
            <Link href="/docs/agents">Agent documentation</Link>
          </footer>
        </Theme>
      </body>
    </html>
  );
}
