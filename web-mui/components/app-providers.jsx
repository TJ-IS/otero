'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import i18n from '@/i18n';
import { AuthProvider } from '@/contexts/AuthContext';
import { Toaster } from '@/components/ui/sonner';
import { LocaleProvider } from '@/components/locale-context';
import { PageActionsProvider } from '@/components/page-actions';
import { api } from '@/api/client';
import { normalizeLocale } from '@/lib/locales';

function ThemeClassSync() {
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => {
      const dark = root.dataset.muiColorScheme === 'dark';
      root.classList.toggle('dark', dark);
      root.style.colorScheme = dark ? 'dark' : 'light';
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-mui-color-scheme'],
    });
    return () => observer.disconnect();
  }, []);
  return null;
}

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
          <ThemeClassSync />
          <ScrollRestore />
          <ActivityBeacon />
          {children}
          <Toaster />
        </PageActionsProvider>
      </AuthProvider>
    </LocaleProvider>
  );
}
