'use client';

import { GlassToaster } from '@/components/liquid-glass/glass-toast';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import '@/i18n';
import { AuthProvider } from '@/contexts/AuthContext';
import { LocaleProvider } from '@/components/locale-context';
import { PageActionsProvider } from '@/components/page-actions';
import { BrowseHistoryProvider } from './browse-history';
import { api } from '@/api/client';
import { normalizeLocale } from '@/lib/locales';

function ScrollRestore() {
  const pathname = usePathname();
  useEffect(() => {
    const saved = sessionStorage.getItem('otero:scroll-restore');
    if (!saved) return;
    sessionStorage.removeItem('otero:scroll-restore');
    const top = Number(saved);
    if (Number.isFinite(top)) requestAnimationFrame(() => window.scrollTo(0, top));
  }, [pathname]);
  return null;
}

function ActivityBeacon() {
  const pathname = usePathname();
  useEffect(() => {
    if (!pathname) return;
    const timer = window.setTimeout(() => {
      api.logClientActivity({ path: `${pathname}${window.location.search}` }).catch(() => null);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [pathname]);
  return null;
}

export function AppProviders({ locale, children }) {
  return (
    <LocaleProvider locale={normalizeLocale(locale)}>
      <AuthProvider>
        <PageActionsProvider>
          <ScrollRestore />
          <ActivityBeacon />
          <BrowseHistoryProvider>{children}</BrowseHistoryProvider>
          <GlassToaster align="center" />
        </PageActionsProvider>
      </AuthProvider>
    </LocaleProvider>
  );
}
