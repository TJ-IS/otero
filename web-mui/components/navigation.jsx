'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowUpRight, LibraryBig } from 'lucide-react';

const links = [
  ['/library', 'Library'],
  ['/journals', 'Journals'],
  ['/dashboard', 'Dashboard'],
  ['/docs/api', 'API'],
];

export function Navigation({ workbench }) {
  const pathname = usePathname();
  return (
    <header className="site-header">
      <div className="shell header-layout">
        <Link href="/" className="wordmark" aria-label="Otero home">
          <span className="brand-icon">
            <LibraryBig size={18} strokeWidth={1.65} />
          </span>
          Otero
        </Link>
        <nav aria-label="Main navigation">
          {links.map(([href, text]) => {
            const active = href.startsWith('/docs')
              ? pathname.startsWith('/docs')
              : pathname === href;
            return (
              <Link key={href} href={href} aria-current={active ? 'page' : undefined}>
                {text}
              </Link>
            );
          })}
        </nav>
        <div className="header-actions">
          <Link href="/search" className="header-search">
            Search
          </Link>
          {workbench && (
            <a className="header-search workbench-link" href="/workbench/library">
              Workbench <ArrowUpRight size={14} strokeWidth={1.65} />
            </a>
          )}
        </div>
      </div>
    </header>
  );
}
