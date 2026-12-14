import { DataGrid, Status, Progress, EmptyState, ErrorState } from '@/components/glass/data';
import { GlassButtonGroupItem } from '@/components/liquid-glass/glass-button-group';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useVirtualizer } from '@tanstack/react-virtual';
import { cn } from '@/lib/utils';
import { useInfiniteItems } from '@/hooks/useInfiniteItems';
import { ITEM_TYPE_LABELS, yearOf, itemTitle, volumeIssuePages } from '@/lib/items';
import { highlight } from '@/lib/highlight';
import { AuthorLinks } from '@/components/AuthorLinks';
import {
  FileText,
  BookOpen,
  GraduationCap,
  BookMarked,
  Presentation,
  File,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';

const TYPE_ICONS = {
  journalArticle: <FileText className="size-3.5 shrink-0" />,
  preprint: <File className="size-3.5 shrink-0" />,
  book: <BookOpen className="size-3.5 shrink-0" />,
  bookSection: <BookMarked className="size-3.5 shrink-0" />,
  conferencePaper: <Presentation className="size-3.5 shrink-0" />,
  thesis: <GraduationCap className="size-3.5 shrink-0" />,
  report: <File className="size-3.5 shrink-0" />,
  document: <FileText className="size-3.5 shrink-0" />,
};

const ROW_HEIGHT = 52;

function SortIcon({ field, sortField, sortDir }) {
  if (sortField !== field) return <ChevronDown className="ml-1 size-3 opacity-20" />;
  return sortDir === 'asc' ? (
    <ChevronUp className="ml-1 size-3 sort-active" />
  ) : (
    <ChevronDown className="ml-1 size-3 sort-active" />
  );
}

function journalOf(item) {
  return item?.fields?.publicationTitle || '';
}

export const ItemTable = memo(function ItemTable({
  filter,
  version,
  restore,
  selectedKey,
  onSelect,
  onStatusChange,
}) {
  const { t } = useTranslation(['library', 'common']);

  const [sortField, setSortField] = useState(restore?.sortField || 'dateModified');
  const [sortDir, setSortDir] = useState(restore?.sortDir || 'desc');
  const scrollRef = useRef(null);
  const restoring = useRef(Boolean(restore));
  const showJournal = !filter?.journal;

  const {
    items: sortedItems,
    total,
    error,
    loading,
    loadingMore,
    hasMore,
    loadMore,
    refresh,
  } = useInfiniteItems({
    filter,
    sortField,
    sortDir,
    pageSize: 100,
    version,
    restore,
  });

  const keyToIndex = useMemo(() => {
    const m = new Map();
    for (let i = 0; i < sortedItems.length; i++) m.set(sortedItems[i].key, i);
    return m;
  }, [sortedItems]);

  const virtualizer = useVirtualizer({
    count: sortedItems.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el || !hasMore || loadingMore || loading) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 600) loadMore();
  }, [hasMore, loadingMore, loading, loadMore]);

  const toggleSort = useCallback(
    (field) => {
      setSortDir((current) => (sortField === field && current === 'asc' ? 'desc' : 'asc'));
      setSortField(field);
      scrollRef.current?.scrollTo(0, 0);
    },
    [sortField],
  );

  const onKeyDown = useCallback(
    (e) => {
      if (!sortedItems.length || e.target.closest('button,a')) return;
      const current = selectedKey != null ? (keyToIndex.get(selectedKey) ?? -1) : -1;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next = Math.min(sortedItems.length - 1, current + 1);
        onSelect(sortedItems[next].key);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = Math.max(0, current - 1);
        onSelect(sortedItems[prev].key);
      } else if (e.key === 'Enter' && selectedKey) {
        e.preventDefault();
      }
    },
    [sortedItems, selectedKey, keyToIndex, onSelect],
  );

  useEffect(() => {
    if (restoring.current) {
      restoring.current = false;
      return;
    }
    if (selectedKey == null) return;
    const idx = keyToIndex.get(selectedKey);
    if (idx !== undefined) virtualizer.scrollToIndex(idx, { align: 'auto' });
  }, [selectedKey, keyToIndex, virtualizer]);

  // The page heading owns the item count, so report it upward.
  useEffect(() => {
    onStatusChange?.({ total: total || 0, loading, firstKey: sortedItems[0]?.key });
  }, [total, loading, onStatusChange, sortedItems]);

  if (error) {
    return (
      <ErrorState message={t('common:loadFailed', { message: error.message })} onRetry={refresh} />
    );
  }

  const hasActiveFilter = Object.values(filter).some(Boolean);
  const searchQuery = filter?.search || '';
  const emptyMessage = hasActiveFilter ? t('table.emptyFiltered') : t('table.emptyImport');
  const colCount = 5;

  const virtualItems = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();
  const paddingTop = virtualItems.length > 0 ? virtualItems[0].start : 0;
  const paddingBottom =
    virtualItems.length > 0 ? totalSize - virtualItems[virtualItems.length - 1].end : 0;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {(loading || loadingMore) && <Progress />}
      <div
        data-table-scroll=""
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-auto"
        tabIndex={0}
        onKeyDown={onKeyDown}
        onScroll={onScroll}
      >
        <DataGrid className="table-fixed">
          <thead className="table-head--sticky">
            <tr>
              {['title', 'authors', 'date', showJournal ? 'journal' : 'vip', 'itemType'].map(
                (field) => {
                  const sortable = field !== 'journal' && field !== 'authors';
                  const label = t(
                    `table.${field === 'date' ? 'year' : field === 'itemType' ? 'type' : field}`,
                  );
                  const direction =
                    sortField === field ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none';
                  return (
                    <th key={field} scope="col" aria-sort={sortable ? direction : undefined}>
                      {sortable ? (
                        <GlassButtonGroupItem
                          data-inline-action=""
                          onClick={() => toggleSort(field)}
                        >
                          {label}
                          <SortIcon field={field} sortField={sortField} sortDir={sortDir} />
                        </GlassButtonGroupItem>
                      ) : (
                        label
                      )}
                    </th>
                  );
                },
              )}
            </tr>
          </thead>
          <tbody>
            {!loading && sortedItems.length === 0 && (
              <tr>
                <td colSpan={colCount}>
                  <EmptyState title={emptyMessage} />
                </td>
              </tr>
            )}
            {paddingTop > 0 && (
              <tr key="__pad-top" aria-hidden="true" style={{ height: paddingTop }}>
                <td colSpan={colCount} style={{ padding: 0, border: 'none' }} />
              </tr>
            )}
            {virtualItems.map((virtualRow) => {
              const it = sortedItems[virtualRow.index];
              const rowTitle = itemTitle(it);
              return (
                <tr
                  key={it.key}
                  data-key={it.key}
                  data-index={virtualRow.index}
                  ref={virtualizer.measureElement}
                  onClick={() => onSelect(it.key)}
                  data-selected={selectedKey === it.key ? '' : undefined}
                  className="cursor-pointer"
                >
                  <td className="truncate font-medium" title={rowTitle}>
                    <GlassButtonGroupItem
                      data-inline-action=""
                      className="table-record"
                      aria-pressed={selectedKey === it.key}
                    >
                      {highlight(rowTitle, searchQuery)}
                    </GlassButtonGroupItem>
                  </td>
                  <td className="w-52 truncate">
                    <AuthorLinks creators={it.creators} query={searchQuery} className="truncate" />
                  </td>
                  <td className="w-[4.5rem] font-mono tabular-nums">
                    {yearOf(it.fields?.date) || '—'}
                  </td>
                  <td
                    className={cn('truncate', showJournal ? 'w-56' : 'w-28 tabular-nums')}
                    title={showJournal ? journalOf(it) : volumeIssuePages(it.fields)}
                  >
                    {showJournal ? journalOf(it) || '—' : volumeIssuePages(it.fields) || '—'}
                  </td>
                  <td className="w-44">
                    <Status variant="secondary">
                      {TYPE_ICONS[it.itemType]}
                      {ITEM_TYPE_LABELS[it.itemType] || it.itemType}
                    </Status>
                  </td>
                </tr>
              );
            })}
            {paddingBottom > 0 && (
              <tr key="__pad-bottom" aria-hidden="true" style={{ height: paddingBottom }}>
                <td colSpan={colCount} style={{ padding: 0, border: 'none' }} />
              </tr>
            )}
          </tbody>
        </DataGrid>
      </div>
    </div>
  );
});
