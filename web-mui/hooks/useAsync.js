import { useEffect, useState, useCallback, useMemo } from 'react';

/**
 * Minimal data-fetching hook with manual refresh trigger.
 * @param {(signal: AbortSignal) => Promise<T>} fetcher
 * @param {Array} deps react deps array
 * @param {{initialData?: T, enabled?: boolean}} options
 * @returns {{ data: T|null, error: Error|null, loading: boolean, refresh: () => void }}
 */
export function useAsync(fetcher, deps = [], { initialData = null, enabled = true } = {}) {
  // A page or filter change starts a new request. A refresh can keep the same
  // results visible until the response arrives (including during polling).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const source = useMemo(() => ({ initialData, enabled }), [...deps, enabled, initialData]);
  const [result, setResult] = useState(null);
  const [reload, setReload] = useState(null);
  const refresh = useCallback(() => setReload({ source }), [source]);
  const request = reload?.source === source ? reload : source;
  const fetch = enabled && (initialData == null || request !== source);
  useEffect(() => {
    if (!fetch) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const data = await fetcher(signal);
        if (!signal.aborted) setResult({ source, request, data, error: null });
      } catch (error) {
        if (!signal.aborted) setResult({ source, request, data: null, error });
      }
    }
    load();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, request, fetch]);

  const settled = result?.request === request;
  return {
    data: result?.source === source ? result.data : initialData,
    error: settled ? result.error : null,
    loading: fetch && !settled,
    refresh,
  };
}
