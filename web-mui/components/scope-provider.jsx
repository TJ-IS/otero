'use client';

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/contexts/AuthContext';
import { api, setRequestScope } from '@/api/client';
import { DEFAULT_SCOPE, SCOPE_COOKIE, EDITOR_HINT_COOKIE, scopeLabel } from '@/lib/scope';
import { stripLocale } from '@/lib/locales';
import { BrowseHistoryProvider } from './browse-history';
import { PageActionsProvider, usePageActions } from './page-actions';
import { toast } from '@ui-sdk/core/toast';
import { FolderOpen, ChevronDown, Check } from 'lucide-react';
import {
  GlassMenu,
  GlassMenuTrigger,
  GlassMenuContent,
  GlassMenuRadioGroup,
  GlassMenuRadioItem,
  GlassMenuLabel,
  GlassMenuGroup,
  GlassMenuSeparator,
} from './liquid-glass/glass-menu';

const ScopeContext = createContext(null);
export const useScope = () => useContext(ScopeContext);

export function ScopeProvider({ children, initialScope, catalog }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { canEdit, ready, address } = useAuth();
  const previous = useRef(initialScope === 'maintenance' ? DEFAULT_SCOPE : initialScope);
  const requested = params.get('scope') || initialScope;
  const options = useMemo(() => {
    if (!canEdit) return catalog;
    const union = catalog.find((entry) => entry.code === 'all');
    if (!union) return catalog;
    return [...catalog, { ...union, code: 'maintenance', journalCount: null }];
  }, [catalog, canEdit]);
  const fallback = requested === 'maintenance' ? previous.current : DEFAULT_SCOPE;
  const scope =
    options.find((entry) => entry.code === requested) ||
    options.find((entry) => entry.code === fallback) ||
    options[0];
  const key = `${scope.code}:${scope.version}:${address || ''}:${canEdit}`;
  useLayoutEffect(() => {
    setRequestScope(scope.code, key);
  }, [scope.code, key]);
  useEffect(() => {
    if (!ready) return;
    // This hint selects the client-rendered shell. Only the API verifies editor privileges.
    document.cookie = `${EDITOR_HINT_COOKIE}=1; path=/; max-age=${canEdit ? 86400 : 0}; samesite=lax`;
    if (scope.code !== 'maintenance') {
      previous.current = scope.code;
      document.cookie = `${SCOPE_COOKIE}=${scope.code}; path=/; max-age=31536000; samesite=lax`;
    }
    if (requested !== scope.code) {
      const url = new URL(location.href);
      url.searchParams.set('scope', scope.code);
      navigate(url.pathname + url.search + url.hash, {
        replace: true,
        preventScrollReset: true,
      });
    }
  }, [requested, scope.code, ready, canEdit, navigate]);
  if (requested === 'maintenance' && !ready) return null;
  return (
    <ScopeContext.Provider value={{ scope, options, journals: scope.journals }}>
      <PageActionsProvider key={key}>
        <BrowseHistoryProvider>{children}</BrowseHistoryProvider>
      </PageActionsProvider>
    </ScopeContext.Provider>
  );
}

export function ScopeMenu() {
  const { scope, options } = useScope();
  const { dirty } = usePageActions();
  const { t } = useTranslation('common');
  const pathname = useLocation().pathname || '/';
  const navigate = useNavigate();
  const pending = useRef(null);
  useEffect(() => () => pending.current?.abort(), [pathname, dirty]);

  async function select(code) {
    pending.current?.abort();
    if (code === scope.code) return;
    if (dirty) {
      toast.info(t('unsavedChangesToast'), { description: t('unsavedSwitchToastDesc') });
      return;
    }
    const next = options.find((entry) => entry.code === code);
    const url = new URL(window.location.href);
    const query = url.searchParams;
    query.set('scope', code);
    for (const param of ['page', 'collection', 'offset']) query.delete(param);
    if (!next.journals.some((j) => j.name === query.get('journal'))) query.delete('journal');
    const path = stripLocale(pathname);
    const reader = path.startsWith('/items/');
    const author = path.startsWith('/authors/');
    const item = reader ? path.split('/').pop() : query.get('item');
    const controller = new AbortController();
    pending.current = controller;
    const request = { scope: code, signal: controller.signal };
    try {
      if (item) await api.getItem(item, request);
      if (author) await api.getAuthor(path.split('/').pop(), request);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error.status !== 404) {
        toast.error(t('scope.failed'));
        return;
      }
      query.delete('item');
      if (reader || author) {
        url.pathname = pathname.replace(path, author ? '/search' : '/library');
        url.hash = '';
      }
      toast.info(t('scope.outside'));
    }
    if (!controller.signal.aborted)
      navigate(url.pathname + url.search + url.hash, {
        preventScrollReset: true,
      });
  }

  const label = scopeLabel(scope, t);
  return (
    <GlassMenu tempo="quick">
      <GlassMenuTrigger className="scope-switch" aria-label={`${t('scope.label')} · ${label}`}>
        <FolderOpen className="scope-folder" size={16} aria-hidden />
        <span className="scope-label">{label}</span>
        <ChevronDown className="scope-chevron" size={13} aria-hidden />
      </GlassMenuTrigger>
      <GlassMenuContent align="end" className="scope-menu">
        <GlassMenuGroup>
          <GlassMenuLabel>{t('scope.label')}</GlassMenuLabel>
          <GlassMenuRadioGroup value={scope.code} onValueChange={select}>
            {options.map((entry) => (
              <ScopeChoice key={entry.code} entry={entry} checked={scope.code === entry.code} />
            ))}
          </GlassMenuRadioGroup>
        </GlassMenuGroup>
      </GlassMenuContent>
    </GlassMenu>
  );
}

function ScopeChoice({ entry, checked }) {
  const { t } = useTranslation('common');
  return (
    <>
      {entry.code === 'maintenance' && <GlassMenuSeparator />}
      <GlassMenuRadioItem value={entry.code} className="scope-choice" data-scope={entry.code}>
        <Check size={16} aria-hidden style={{ visibility: checked ? 'visible' : 'hidden' }} />
        <span>{scopeLabel(entry, t)}</span>
        {entry.journalCount != null && (
          <span className="scope-number">{t('scope.count', { count: entry.journalCount })}</span>
        )}
      </GlassMenuRadioItem>
    </>
  );
}
