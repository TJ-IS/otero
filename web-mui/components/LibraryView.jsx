'use client';

import { overlayGlass } from '@/components/glass/materials';
import {
  GlassDialog,
  GlassDialogContent,
  GlassDialogClose,
  GlassDialogTitle,
  GlassDialogDescription,
  GlassDialogFooter,
} from '@/components/liquid-glass/glass-dialog';
import { toast } from '@ui-sdk/core/toast';
import { lazy, Suspense, useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from '@/lib/router';
import { api, clearBrowseCache } from '@/api/client';
import { usePageMeta } from '@/hooks/usePageMeta';
import { websiteJsonLd } from '@/lib/seo';
import { Progress } from './glass/data';
import { LibraryList } from '@/components/LibraryList';
import { ItemDetail } from '@/components/ItemDetail';
import { LibraryToolbar } from '@/components/LibraryToolbar';
import { ArticleInspector } from '@/components/ArticleInspector';
import { BrowserLayout } from './BrowserLayout';
import { useAuth } from '@/contexts/AuthContext';
import { useBrowseReturn } from './browse-history';
import { useScope } from './scope-provider';
import { useIsMobile } from '@/hooks/useMediaQuery';

const ItemTable = lazy(() => import('./ItemTable').then((m) => ({ default: m.ItemTable })));
const LibraryWorkbench = lazy(() =>
  import('./LibraryWorkbench').then((m) => ({ default: m.LibraryWorkbench })),
);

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
  const initialItemKey = searchParams.get('item') || point?.key;
  const requestedItemKey = /^[a-z0-9]{8}$/i.test(initialItemKey || '') ? initialItemKey : null;
  const previousItem = useRef(requestedItemKey);
  const [selectedKey, setSelectedKey] = useState(requestedItemKey);
  const [previewItem, setPreviewItem] = useState(null);
  const [itemsVersion, setItemsVersion] = useState(0);
  const [journalsVersion, setJournalsVersion] = useState(0);
  const shouldPreview = useRef(!requestedItemKey);
  const [tableStatus, setTableStatus] = useState({ total: 0, loading: true });
  const [detailOpen, setDetailOpen] = useState(Boolean(requestedItemKey));
  const [detailDirty, setDetailDirty] = useState(false);
  const editingDraft = useRef(false);
  const trackDraft = useCallback((dirty) => {
    editingDraft.current = dirty;
    setDetailDirty(dirty);
  }, []);
  const [confirmSwitchTarget, setConfirmSwitchTarget] = useState(null);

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
  const refreshSidebar = useCallback(() => setJournalsVersion((version) => version + 1), []);

  useEffect(() => {
    if (editingDraft.current || previousItem.current === requestedItemKey) return;
    previousItem.current = requestedItemKey;
    setSelectedKey(requestedItemKey);
    setDetailOpen(Boolean(requestedItemKey));
    shouldPreview.current = !requestedItemKey;
  }, [requestedItemKey]);

  const onFilterChange = useCallback(
    (next) => {
      if (Object.entries(next).every(([field, value]) => filter[field] === value)) return;
      if (detailDirty) {
        toast.warning(t('common:unsavedChangesToast'));
        return;
      }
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
    [filter, searchParams, scope.code, detailDirty, navigate, t],
  );

  const onSearch = useCallback(
    (search) => onFilterChange({ search: search || null }),
    [onFilterChange],
  );

  const selectItem = useCallback(
    (key, item) => {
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
    [navigate],
  );

  const onImported = useCallback(
    async (result, toastId) => {
      toast.success(
        t('import.success', { title: result.parent?.fields?.title || t('import.unrecognized') }),
        {
          id: toastId,
          description: t('import.type', {
            type:
              t(`item:type.${result.parent?.itemType}`, {
                defaultValue: result.parent?.itemType,
              }) ||
              result.parent?.itemType ||
              '—',
          }),
        },
      );
      refreshItems();
      refreshSidebar();
      const key = result.parent?.key;
      if (!key || editingDraft.current) return;
      if (scope.code !== 'maintenance') {
        try {
          await api.getItem(key);
        } catch (error) {
          if (error.status === 404) toast.info(t('common:scope.importedOutside'));
          else if (error.name !== 'AbortError')
            toast.error(t('common:loadFailed', { message: error.message }));
          return;
        }
      }
      if (!editingDraft.current) selectItem(key);
    },
    [refreshItems, refreshSidebar, selectItem, scope.code, t],
  );

  const onItemDeleted = useCallback(() => {
    selectItem(null);
    trackDraft(false);
    refreshItems();
    refreshSidebar();
    toast.success(t('itemDeleted'));
  }, [refreshItems, refreshSidebar, selectItem, trackDraft, t]);

  const onSelect = useCallback(
    (key, item) => {
      if (key === selectedKey) return;
      if (detailDirty) {
        setConfirmSwitchTarget(key);
        return;
      }
      selectItem(key, item);
    },
    [selectedKey, detailDirty, selectItem],
  );

  const confirmSwitch = useCallback(() => {
    if (confirmSwitchTarget) {
      trackDraft(false);
      selectItem(confirmSwitchTarget);
      setConfirmSwitchTarget(null);
    }
  }, [confirmSwitchTarget, selectItem, trackDraft]);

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

  const fileInputRef = useRef(null);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'i') {
        event.preventDefault();
        if (!canEdit) {
          toast.error(t('common:connectWhitelistFirst'));
          return;
        }
        if (!detailDirty) fileInputRef.current?.click();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [detailOpen, detailDirty, canEdit, t]);

  return (
    <BrowserLayout
      className="library"
      data-view={effectiveView}
      data-inspecting={detailOpen}
      column={
        <>
          <LibraryToolbar
            locked={detailDirty}
            filter={filter}
            onImported={onImported}
            refreshItems={refreshItems}
            onSearch={onSearch}
            onFilterChange={onFilterChange}
            journalsVersion={journalsVersion}
            fileInputRef={fileInputRef}
            onSelectItem={onSelect}
            total={tableStatus.total}
            loading={tableStatus.loading}
            viewMode={effectiveView}
            onViewModeChange={changeView}
            canUseTable={canUseTable}
            tools={
              canEdit && (
                <Suspense fallback={null}>
                  <LibraryWorkbench
                    onImport={() => fileInputRef.current?.click()}
                    onItemCreated={(item) => onImported({ parent: item })}
                  />
                </Suspense>
              )
            }
          />

          <div className="library-results" id="library-items">
            {effectiveView === 'table' ? (
              <Suspense fallback={<Progress />}>
                <ItemTable
                  filter={filter}
                  version={itemsVersion}
                  restore={point?.results}
                  selectedKey={selectedKey}
                  onSelect={onSelect}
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
                onSelect={onSelect}
                onStatusChange={reportResults}
              />
            )}
          </div>
        </>
      }
    >
      <ArticleInspector
        inline
        open={detailOpen && !!selectedKey}
        hasResults={!tableStatus.loading && tableStatus.total > 0}
        onClose={() => {
          if (detailDirty) {
            toast.info(t('common:unsavedChangesToast'), {
              description: t('common:unsavedCloseDesc'),
            });
            return;
          }
          selectItem(null);
        }}
      >
        <ItemDetail
          key={selectedKey}
          itemKey={selectedKey}
          previewItem={previewItem?.key === selectedKey ? previewItem : null}
          initialAbstractOpen={point?.key === selectedKey && point?.abstractOpen}
          onDeleted={onItemDeleted}
          onChanged={refreshItems}
          onDirtyChange={trackDraft}
        />
      </ArticleInspector>

      <GlassDialog
        alert
        open={Boolean(confirmSwitchTarget)}
        onOpenChange={(open) => {
          if (!open) setConfirmSwitchTarget(null);
        }}
      >
        <GlassDialogContent {...overlayGlass}>
          <header>
            <GlassDialogTitle>{t('common:unsavedSwitchTitle')}</GlassDialogTitle>
            <GlassDialogDescription>{t('common:unsavedSwitchDesc')}</GlassDialogDescription>
          </header>
          <GlassDialogFooter>
            <GlassDialogClose>{t('common:continueEditing')}</GlassDialogClose>
            <GlassDialogClose variant="destructive" onClick={confirmSwitch}>
              {t('common:discardAndSwitch')}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </BrowserLayout>
  );
}
