import { lazy, Suspense, useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from '@/lib/router';
import { clearBrowseCache } from '@/api/client';
import { usePageMeta } from '@/hooks/usePageMeta';
import { websiteJsonLd } from '@/lib/seo';
import { Progress } from '@/components/glass/data';
import { LibraryList } from '@/features/library/LibraryList';
import { ItemDetail } from '@/features/library/ItemDetail';
import { LibraryToolbar } from '@/features/library/LibraryToolbar';
import { ArticleInspector } from '@/features/library/ArticleInspector';
import { BrowserLayout } from './BrowserLayout';
import { useAuth } from '@/contexts/AuthContext';
import { useBrowseReturn } from '@/components/browse-history';
import { useScope } from '@/components/scope-provider';
import { useIsMobile } from '@/hooks/useMediaQuery';

const ItemTable = lazy(() => import('./ItemTable').then((m) => ({ default: m.ItemTable })));

function parseYearParam(value) {
  if (value == null || value === '') return null;
  if (!/^\d+$/.test(String(value))) return null;
  const year = Number(value);
  if (!Number.isSafeInteger(year) || year < 1500 || year > 2099) return null;
  return year;
}

export function LibraryView() {
  const { t } = useTranslation(['library', 'common']);
  const { canEdit } = useAuth();
  const { scope } = useScope();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const point = useBrowseReturn();
  const [viewMode, setViewMode] = useState(point?.table ? 'table' : 'list');

  usePageMeta({
    title: t('common:seo.libraryTitle'),
    description: t('common:seo.libraryDescription'),
    canonicalPath: '/library',
    jsonLd: websiteJsonLd(),
  });

  const filter = useMemo(() => {
    const options = {};
    for (const field of ['hasPdf', 'hasFullText']) {
      const value = searchParams.get(field);
      options[field] = ['true', '1'].includes(value)
        ? '1'
        : ['false', '0'].includes(value)
          ? '0'
          : null;
    }
    const status = searchParams.get('yearStatus');
    return {
      ...options,
      yearStatus: ['missing', 'invalid'].includes(status) ? status : null,
      type: searchParams.get('type') || null,
      journal: searchParams.get('journal') || null,
      collection: searchParams.get('collection') || null,
      search: searchParams.get('search') || null,
      year: parseYearParam(searchParams.get('year')),
    };
  }, [searchParams]);
  const itemParam = searchParams.get('item');
  const requestedItemKey = /^[a-z0-9]{8}$/i.test(itemParam || '') ? itemParam : null;
  // The first desktop preview may have no item parameter. Consuming its
  // scroll restoration point must not clear the selected article.
  const initialItemKey = requestedItemKey || point?.key || null;
  const previousItem = useRef(requestedItemKey);
  const [selectedKey, setSelectedKey] = useState(initialItemKey);
  const [previewItem, setPreviewItem] = useState(null);
  const [itemsVersion, setItemsVersion] = useState(0);
  const shouldPreview = useRef(!initialItemKey);
  const [tableStatus, setTableStatus] = useState({ total: 0, loading: true });
  const [detailOpen, setDetailOpen] = useState(Boolean(initialItemKey));

  useEffect(() => {
    try {
      const stored = localStorage.getItem('otero:library-view');
      if (stored === 'table' || stored === 'list') setViewMode(stored);
    } catch {}
  }, []);

  const canUseTable = canEdit && !isMobile;
  const effectiveView = canUseTable && viewMode === 'table' ? 'table' : 'list';
  const changeView = useCallback((next) => {
    setViewMode(next);
    try {
      localStorage.setItem('otero:library-view', next);
    } catch {}
  }, []);

  const refreshItems = useCallback(() => {
    clearBrowseCache();
    setItemsVersion((version) => version + 1);
  }, []);

  useEffect(() => {
    if (previousItem.current === requestedItemKey) return;
    previousItem.current = requestedItemKey;
    setSelectedKey(requestedItemKey);
    setDetailOpen(Boolean(requestedItemKey));
    shouldPreview.current = !requestedItemKey;
  }, [requestedItemKey]);

  const onFilterChange = useCallback(
    (next) => {
      if (Object.entries(next).every(([field, value]) => filter[field] === value)) return;
      shouldPreview.current = true;
      document.getElementById('library-items')?.scrollTo(0, 0);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('item');
      for (const field of Object.keys(filter)) {
        if (field in next) {
          if (next[field]) nextParams.set(field, next[field]);
          else nextParams.delete(field);
        }
      }
      // Filters only drive the client list. A route navigation would request a
      // fresh copy of the page before the list can start its own request.
      nextParams.set('scope', scope.code);
      const url = new URL(window.location.href);
      url.search = nextParams.toString();
      if (url.href !== window.location.href)
        navigate(url.pathname + url.search + url.hash, { replace: true, scroll: false });
      setSelectedKey(null);
      setDetailOpen(false);
    },
    [filter, searchParams, scope.code, navigate],
  );

  const onSearch = useCallback(
    (search) => onFilterChange({ search: search || null }),
    [onFilterChange],
  );

  const selectItem = useCallback(
    (key, item) => {
      if (key === selectedKey) return;
      previousItem.current = key;
      shouldPreview.current = false;
      setSelectedKey(key);
      setPreviewItem(item);
      setDetailOpen(Boolean(key));
      const url = new URL(window.location.href);
      if (key) url.searchParams.set('item', key);
      else url.searchParams.delete('item');
      if (url.href !== window.location.href)
        navigate(url.pathname + url.search + url.hash, { replace: true, scroll: false });
    },
    [navigate, selectedKey],
  );

  const reportResults = useCallback(({ total, loading, firstKey, firstItem }) => {
    setTableStatus({ total, loading });
    if (!loading && firstKey && shouldPreview.current) {
      shouldPreview.current = false;
      if (window.matchMedia('(min-width: 768px)').matches) {
        setSelectedKey(firstKey);
        setPreviewItem(firstItem);
        setDetailOpen(true);
      }
    }
  }, []);

  return (
    <BrowserLayout
      className="library"
      data-view={effectiveView}
      data-inspecting={detailOpen}
      column={
        <>
          <LibraryToolbar
            filter={filter}
            refreshItems={refreshItems}
            onSearch={onSearch}
            onFilterChange={onFilterChange}
            journalsVersion={itemsVersion}
            total={tableStatus.total}
            loading={tableStatus.loading}
            viewMode={effectiveView}
            onViewModeChange={changeView}
            canUseTable={canUseTable}
          />

          <div className="library-results" id="library-items">
            {effectiveView === 'table' ? (
              <Suspense fallback={<Progress />}>
                <ItemTable
                  filter={filter}
                  version={itemsVersion}
                  restore={point?.results}
                  selectedKey={selectedKey}
                  onSelect={selectItem}
                  onStatusChange={reportResults}
                />
              </Suspense>
            ) : (
              <LibraryList
                point={point}
                filter={filter}
                version={itemsVersion}
                restore={point?.results}
                selectedKey={selectedKey}
                onSelect={selectItem}
                onStatusChange={reportResults}
              />
            )}
          </div>
        </>
      }
    >
      <ArticleInspector
        open={detailOpen && !!selectedKey}
        hasResults={!tableStatus.loading && tableStatus.total > 0}
        onClose={() => selectItem(null)}
      >
        <ItemDetail
          key={selectedKey}
          itemKey={selectedKey}
          previewItem={previewItem?.key === selectedKey ? previewItem : null}
          initialAbstractOpen={point?.key === selectedKey && point?.abstractOpen}
        />
      </ArticleInspector>
    </BrowserLayout>
  );
}
