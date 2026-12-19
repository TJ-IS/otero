import { useCallback, useEffect, useRef, useState } from 'react';
import { useBrowseHistory } from '@/components/browse-history';
import { useAuth } from '@/contexts/AuthContext';
import { usePreload } from '@/hooks/usePreload';
import { api, clearBrowseCache, itemListPath } from '@/api/client';

/**
 * Infinite-scroll pagination over GET /api/items.
 *
 * Fetches page 1 whenever any of `filter` / `sortField` / `sortDir` / `version`
 * changes (resetting the accumulated list), and appends further pages via
 * loadMore(). Server-side sort means changing the sort re-queries from page 1
 * rather than re-ordering a partial in-memory list.
 *
 * @returns {{
 *   items: object[], total: number, loading: boolean, loadingMore: boolean,
 *   error: Error|null, hasMore: boolean, loadMore: () => void
 * }}
 */
export function useInfiniteItems({
  filter = {},
  sortField = 'dateModified',
  sortDir = 'desc',
  pageSize = 100,
  libraryRows = false,
  version = 0,
  enabled = true,
  restore,
} = {}) {
  const history = useBrowseHistory();
  const { address, canEdit, ready } = useAuth();
  const {
    type,
    journal,
    collection,
    search,
    year,
    hasPdf,
    hasFullText,
    yearStatus,
    yearFrom,
    yearTo,
  } = filter;
  usePreload(
    import.meta.env.SSR && enabled
      ? itemListPath({ ...filter, pageSize, libraryRows, sortField, sortDir })
      : null,
  );
  const signature = JSON.stringify([
    address,
    canEdit,
    type,
    journal,
    collection,
    search,
    year,
    hasPdf,
    hasFullText,
    yearStatus,
    yearFrom,
    yearTo,
    sortField,
    sortDir,
    pageSize,
    libraryRows,
  ]);
  const initial = enabled && restore?.signature === signature ? restore : null;
  const restoring = useRef(Boolean(initial));
  const [items, setItems] = useState(initial?.items || []);
  const [total, setTotal] = useState(initial?.total || 0);
  const [page, setPage] = useState(initial?.page || 1);
  const [totalPages, setTotalPages] = useState(initial?.totalPages || 0);
  const [loading, setLoading] = useState(!initial);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failure, setFailure] = useState(null);
  const error = failure?.error;

  // Guards against out-of-order responses when filters/sort change rapidly.
  const reqIdRef = useRef(0);
  const abortRef = useRef(null);

  useEffect(() => {
    const current = history.current;
    if (!ready || loading || (error && !items.length) || !enabled) return;
    current.results = { signature, items, total, page, totalPages, sortField, sortDir };
    return () => {
      current.results = null;
    };
  }, [
    history,
    ready,
    loading,
    error,
    enabled,
    signature,
    items,
    total,
    page,
    totalPages,
    sortField,
    sortDir,
  ]);

  const fetchPage = useCallback(
    async (pageNum, { append }) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const reqId = ++reqIdRef.current;
      setFailure(null);
      if (append) setLoadingMore(true);
      else setLoading(true);
      try {
        const res = await api.listItems({
          type,
          journal,
          collection,
          search,
          year,
          hasPdf,
          hasFullText,
          yearStatus,
          yearFrom,
          yearTo,
          page: pageNum,
          pageSize,
          libraryRows,
          reuse: libraryRows && !canEdit,
          sortField,
          sortDir,
          signal: controller.signal,
        });
        if (controller.signal.aborted || reqId !== reqIdRef.current) return; // superseded by a newer request
        setItems((prev) => {
          if (!append) return res.items;
          const keys = new Set(prev.map((item) => item.key));
          return [...prev, ...res.items.filter((item) => !keys.has(item.key))];
        });
        setTotal(res.total);
        setTotalPages(res.totalPages);
        setPage(res.page);
        setFailure(null);
      } catch (e) {
        if (reqId !== reqIdRef.current || e.name === 'AbortError') return;
        setFailure({ error: e, append });
      } finally {
        if (reqId === reqIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [
      type,
      journal,
      collection,
      search,
      year,
      hasPdf,
      hasFullText,
      yearStatus,
      yearFrom,
      yearTo,
      pageSize,
      libraryRows,
      canEdit,
      sortField,
      sortDir,
    ],
  );

  // Reset to page 1 on any filter/sort/version change.
  useEffect(() => {
    if (!ready) return;
    if (restoring.current) {
      restoring.current = false;
      return;
    }
    if (!enabled) {
      abortRef.current?.abort();
      reqIdRef.current++;
      setFailure(null);
      setLoadingMore(false);
      setItems([]);
      setTotal(0);
      setTotalPages(0);
      setPage(1);
      setLoading(false);
      return;
    }
    setItems([]);
    setTotal(0);
    setPage(1);
    setTotalPages(0);
    setLoadingMore(false);
    fetchPage(1, { append: false });
  }, [fetchPage, version, enabled, address, canEdit, ready]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const hasMore = page < totalPages;

  const loadMore = useCallback(() => {
    if (loading || loadingMore || !hasMore) return;
    fetchPage(page + 1, { append: true });
  }, [loading, loadingMore, hasMore, page, fetchPage]);

  const refresh = useCallback(() => {
    if (libraryRows) clearBrowseCache();
    return fetchPage(1, { append: false });
  }, [fetchPage, libraryRows]);
  const retry = failure?.append ? loadMore : refresh;
  return { items, total, loading, loadingMore, error, hasMore, loadMore, refresh, retry };
}
