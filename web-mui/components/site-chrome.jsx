'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Navigation } from './navigation';

export function SiteChrome({ children, workbench }) {
  const pathname = usePathname();
  const insideWorkbench = pathname?.startsWith('/workbench');
  if (insideWorkbench) return children;

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Navigation workbench={workbench} />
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
    </>
  );
}
