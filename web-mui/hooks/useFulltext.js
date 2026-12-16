import { useEffect } from 'react';
import { api } from '@/api/client';
import { useAsync } from './useAsync';

const ACTIVE_STATES = new Set(['submitting', 'pending', 'running', 'converting']);

function textFormat(row) {
  if (row?.state !== 'done') return null;
  if (row.markdown?.trim()) return 'markdown';
  if (row.plainText?.trim()) return 'plainText';
  return null;
}

export function useFulltext(itemKey, scope) {
  const query = useAsync((signal) => api.getFulltext(itemKey, { signal, scope }), [itemKey, scope]);
  const { data, loading, error, refresh } = query;
  const state = data?.state || (loading ? 'loading' : 'idle');
  const active = ACTIVE_STATES.has(state);

  useEffect(() => {
    if (!active || loading || error) return;
    const resume = () => {
      if (!document.hidden) refresh();
    };
    const timer = setTimeout(resume, 3000);
    document.addEventListener('visibilitychange', resume);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [active, loading, error, refresh]);

  return { ...query, scope, state, active, format: textFormat(data) };
}
