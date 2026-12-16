'use client';

import { ArticleList } from './ArticleList';
import { Progress, EmptyState, ErrorState } from '@/components/glass/data';
import { Action } from '@/components/glass/actions';
import { memo, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen } from 'lucide-react';
import { useInfiniteItems } from '@/hooks/useInfiniteItems';
import { useAuth } from '@/contexts/AuthContext';

export const LibraryList = memo(function LibraryList({
  filter,
  version,
  restore,
  point,
  selectedKey,
  onSelect,
  onStatusChange,
}) {
  const { t } = useTranslation(['library', 'common']);
  const { canEdit } = useAuth();
  const { items, total, loading, loadingMore, error, hasMore, loadMore, refresh, retry } =
    useInfiniteItems({
      filter,
      sortField: 'dateModified',
      sortDir: 'desc',
      pageSize: 100,
      libraryRows: true,
      version,
      restore,
    });
  const query = filter?.search || '';

  useEffect(() => {
    onStatusChange?.({ total: total || 0, loading, firstKey: items[0]?.key, firstItem: items[0] });
  }, [loading, onStatusChange, total, items]);

  if (error && !items.length) {
    return (
      <div className="list">
        <ErrorState
          message={t('common:loadFailed', { message: error.message })}
          onRetry={refresh}
        />
      </div>
    );
  }

  if (loading && items.length === 0) return <Progress />;

  if (!loading && items.length === 0) {
    const filtered = Object.values(filter).some(Boolean);
    const emptyMessage = t(
      filtered ? 'table.emptyFiltered' : canEdit ? 'table.emptyImport' : 'table.empty',
    );
    return (
      <div className="list">
        <EmptyState icon={BookOpen} title={emptyMessage} />
      </div>
    );
  }

  return (
    <div className="library-list">
      {loading && <Progress />}
      <ArticleList
        items={items}
        query={query}
        selectedKey={selectedKey}
        onSelect={onSelect}
        restore={point}
      />
      {error ? (
        <ErrorState message={t('common:loadFailed', { message: error.message })} onRetry={retry} />
      ) : hasMore ? (
        <div className="load-more">
          <Action size="sm" onClick={loadMore} loading={loadingMore}>
            {loadingMore ? t('common:loading') : t('search.loadMore')}
          </Action>
        </div>
      ) : null}
    </div>
  );
});
