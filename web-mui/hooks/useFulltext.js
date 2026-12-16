import { useEffect } from 'react';
import { api } from '@/api/client';
import { useAuth } from '@/contexts/AuthContext';
import { useAsync } from './useAsync';

const ACTIVE_STATES = new Set(['submitting', 'pending', 'running', 'converting']);

function textFormat(row) {
  if (row?.state !== 'done') return null;
  if (row.markdown?.trim()) return 'markdown';
  if (row.plainText?.trim()) return 'plainText';
  return null;
}

export function useFulltext(itemKey, scope) {
  const { canEdit, ready } = useAuth();
  const query = useAsync(
    (signal) => api.getFulltext(itemKey, { signal, scope, reuse: !canEdit }),
    [itemKey, scope, canEdit],
    { enabled: ready },
  );
  const { data, loading, error, refresh } = query;
  const state = data?.state || (loading || !ready ? 'loading' : 'idle');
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

  return { ...query, loading: loading || !ready, scope, state, active, format: textFormat(data) };
}
