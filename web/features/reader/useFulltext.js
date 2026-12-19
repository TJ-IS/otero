import { api } from '@/api/client';
import { useAuth } from '@/contexts/AuthContext';
import { useAsync } from '@/hooks/useAsync';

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
  return {
    ...query,
    loading: query.loading || !ready,
    scope,
    format: textFormat(query.data),
  };
}
