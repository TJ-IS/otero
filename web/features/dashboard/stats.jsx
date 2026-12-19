import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw } from 'lucide-react';
import { Action } from '@/components/glass/buttons';
import { usePreload } from '@/hooks/usePreload';
import { useAsync } from '@/hooks/useAsync';
import { useAuth } from '@/contexts/AuthContext';
import { useScope } from '@/components/scope-provider';
import { api } from '@/api/client';
import { openURL } from '@/lib/api';

const freshness = 5 * 60 * 1000;

export function useStats(path, initial) {
  const { ready, canEdit } = useAuth();
  const { scope } = useScope();
  const seed = !canEdit && scope.code === initial?.scope ? initial : null;
  usePreload(seed ? null : path);
  const force = useRef(false);
  const { data, loading, error, refresh } = useAsync(
    (signal) => {
      const manual = force.current;
      force.current = false;
      return api.statistics(path, { signal, force: manual });
    },
    [path],
    { initialData: seed, enabled: ready && Boolean(path) },
  );
  const update = useCallback(() => {
    force.current = true;
    refresh();
  }, [refresh]);
  useEffect(() => {
    if (!ready || loading || error || !data) return;
    const remaining = () => data.generatedAt + freshness - Date.now();
    const reload = () => {
      if (!document.hidden && remaining() <= 0) refresh();
    };
    const timer = setTimeout(reload, Math.min(freshness, Math.max(1000, remaining() + 20)));
    document.addEventListener('visibilitychange', reload);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', reload);
    };
  }, [ready, loading, error, data, refresh]);
  return {
    data: error ? null : data?.value,
    generatedAt: data?.generatedAt,
    error,
    loading: (!ready && !data) || loading,
    refresh: update,
  };
}
export function useOverview(initial) {
  const { scope } = useScope();
  const { canEdit } = useAuth();
  return useStats(
    canEdit ? '/api/stats/overview' : openURL('/stats/overview', { scope: scope.code }),
    initial?.value?.resourceCounts && initial.value.itemTypes ? initial : null,
  );
}

export function useTimeline(initial) {
  const { scope } = useScope();
  const { canEdit } = useAuth();
  return useStats(
    canEdit ? '/api/stats/years' : openURL('/stats/timeline', { scope: scope.code }),
    Array.isArray(initial?.value?.years) ? initial : null,
  );
}

export function StatsRefresh({ queries, compact = false }) {
  const { t, i18n } = useTranslation(['dashboard', 'common']);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const stamps = queries.map((q) => q.generatedAt).filter(Boolean);
  return (
    <div className="stats-refresh">
      {mounted && stamps.length > 0 && (
        <time dateTime={new Date(Math.min(...stamps)).toISOString()}>
          {t('updated', { time: new Date(Math.min(...stamps)).toLocaleTimeString(i18n.language) })}
        </time>
      )}
      <Action
        compact={compact}
        title={t('common:refresh')}
        size="sm"
        disabled={queries.some((q) => q.loading)}
        onClick={() => queries.forEach((q) => q.refresh())}
      >
        <RefreshCw size={14} />
        {!compact && t('common:refresh')}
      </Action>
    </div>
  );
}
