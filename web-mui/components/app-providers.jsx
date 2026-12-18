'use client';

import { toast } from '@ui-sdk/core/toast';
import { lazy, Suspense, useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { AuthProvider } from '@/contexts/AuthContext';
import { LocaleProvider } from '@/components/locale-context';
import { ScopeProvider } from './scope-provider';
import { api } from '@/api/client';
import { normalizeLocale } from '@/lib/locales';
import { workspaceScroller } from './browse-history';

const GlassToaster = lazy(() => import('./liquid-glass/glass-toast'));

function Notifications() {
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (active) return;
    const show = () => {
      if (toast.toasts().length) setActive(true);
    };
    const unsubscribe = toast.subscribe(show);
    show();
    return unsubscribe;
  }, [active]);
  return active ? (
    <Suspense fallback={null}>
      <GlassToaster align="center" />
    </Suspense>
  ) : null;
}

function ScrollRestore() {
  const pathname = useLocation().pathname;
  useEffect(() => {
    const saved = sessionStorage.getItem('otero:scroll-restore');
    if (!saved) return;
    sessionStorage.removeItem('otero:scroll-restore');
    const top = Number(saved);
    if (Number.isFinite(top)) requestAnimationFrame(() => workspaceScroller().scrollTo(0, top));
  }, [pathname]);
  return null;
}

function ActivityBeacon() {
  const pathname = useLocation().pathname;
  useEffect(() => {
    if (!pathname) return;
    const timer = window.setTimeout(() => {
      api.logClientActivity({ path: `${pathname}${window.location.search}` }).catch(() => null);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [pathname]);
  return null;
}

export function AppProviders({ locale, messages, children, catalog, initialScope }) {
  return (
    <LocaleProvider messages={messages} locale={normalizeLocale(locale)}>
      <AuthProvider>
        <ScopeProvider catalog={catalog} initialScope={initialScope}>
          <ScrollRestore />
          <ActivityBeacon />
          {children}
        </ScopeProvider>
        <Notifications />
      </AuthProvider>
    </LocaleProvider>
  );
}
