'use client';

import { useBrowseReturn } from './browse-history';
import { ArticleList } from './ArticleList';
import { Progress, EmptyState, ErrorState } from '@/components/glass/data';
import { Action, QueryField } from '@/components/glass/actions';
import { toast } from '@ui-sdk/core/toast';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from '@/lib/router';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import { useInfiniteItems } from '@/hooks/useInfiniteItems';
import { usePageMeta } from '@/hooks/usePageMeta';
import { ItemDetail } from '@/components/ItemDetail';
import { ArticleInspector } from '@/components/ArticleInspector';
import { SearchLanding } from './SearchLanding';

export const SearchPage = memo(function SearchPage() {
  const { t } = useTranslation('common');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const submitted = searchParams.get('q')?.trim() || '';
  const [focus, setFocus] = useState(false);
  usePageMeta({
    title: t('seo.searchTitle'),
    description: t('seo.searchDescription'),
    canonicalPath: '/search',
    robots: submitted ? 'noindex, follow' : 'index, follow',
  });

  function submit(value) {
    const next = value.trim();
    if (next === submitted) return;
    setFocus(!next);
    const url = new URL(window.location.href);
    if (next) url.searchParams.set('q', next);
    else url.searchParams.delete('q');
    url.searchParams.delete('item');
    if (url.href !== window.location.href)
      navigate(url.pathname + url.search + url.hash, { replace: true, scroll: false });
  }

  return submitted ? (
    <SearchResults key={submitted} submitted={submitted} onSubmit={submit} />
  ) : (
    <SearchLanding onSubmit={submit} focus={focus} />
  );
});

function SearchResults({ submitted, onSubmit }) {
  const { t } = useTranslation(['library', 'common']);
  const navigate = useNavigate();
  const [input, setInput] = useState(submitted);
  const sentinelRef = useRef(null);
  const composing = useRef(false);
  const point = useBrowseReturn();
  const [params] = useSearchParams();
  const initialKey = point?.key || params.get('item');
  const shouldPreview = useRef(!initialKey);
  const [selectedKey, setSelectedKey] = useState(initialKey);
  const [detailOpen, setDetailOpen] = useState(Boolean(initialKey));
  const [detailDirty, setDetailDirty] = useState(false);

  const filter = useMemo(() => ({ search: submitted }), [submitted]);
  const { items, total, error, loading, loadingMore, hasMore, loadMore, refresh, retry } =
    useInfiniteItems({
      filter,
      pageSize: 50,
      restore: point?.results,
    });

  useEffect(() => {
    if (!loading && items[0] && shouldPreview.current) {
      shouldPreview.current = false;
      if (window.matchMedia('(min-width: 768px)').matches) {
        setSelectedKey(items[0].key);
        setDetailOpen(true);
      }
    }
  }, [loading, items]);

  const selectItem = useCallback(
    (key) => {
      setSelectedKey(key);
      setDetailOpen(Boolean(key));
      const url = new URL(window.location.href);
      if (key) url.searchParams.set('item', key);
      else url.searchParams.delete('item');
      if (url.href !== window.location.href)
        navigate(url.pathname + url.search + url.hash, { replace: true, scroll: false });
    },
    [navigate],
  );

  const onSelect = useCallback(
    (key) => {
      if (key === selectedKey) return;
      if (detailDirty) {
        toast.info(t('common:unsavedChangesToast'), {
          description: t('common:unsavedSwitchToastDesc'),
        });
        return;
      }
      selectItem(key);
    },
    [selectedKey, detailDirty, t, selectItem],
  );

  const onItemDeleted = useCallback(() => {
    selectItem(null);
    setDetailDirty(false);
    refresh();
    toast.success(t('itemDeleted'));
  }, [refresh, t, selectItem]);

  const closeDetail = useCallback(() => {
    if (detailDirty) {
      toast.info(t('common:unsavedChangesToast'), { description: t('common:unsavedCloseDesc') });
      return;
    }
    selectItem(null);
  }, [detailDirty, t, selectItem]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || loading || loadingMore || error) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore();
      },
      { root: node.closest('.search-body'), rootMargin: '600px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading, loadingMore, loadMore, error]);

  const resultCount = total || 0;

  return (
    <div className="browser search-page" data-inspecting={detailOpen}>
      <div className="browser-column">
        <header className="search-header">
          <h1 className="sr-only">{submitted}</h1>
          <form
            role="search"
            className="search-bar"
            onSubmit={(event) => {
              event.preventDefault();
              if (!detailDirty && !composing.current) onSubmit(input);
            }}
          >
            <QueryField
              disabled={detailDirty}
              placeholder={t('search.placeholder')}
              mobilePlaceholder={t('search.mobilePlaceholder')}
              aria-label={t('search.label')}
              value={input}
              onCompositionStart={() => {
                composing.current = true;
              }}
              onCompositionEnd={() => {
                composing.current = false;
              }}
              onValueChange={(value) =>
                value || composing.current ? setInput(value) : onSubmit('')
              }
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  onSubmit('');
                }
              }}
            />
            {!detailDirty && input.trim() && input.trim() !== submitted && (
              <Action compact type="submit" primary title={t('search.label')}>
                <ArrowRight aria-hidden />
              </Action>
            )}
          </form>
        </header>

        <div className="search-body">
          {error && !items.length ? (
            <ErrorState
              message={t('search.failed', { message: error.message })}
              onRetry={refresh}
            />
          ) : loading && items.length === 0 ? (
            <Progress />
          ) : resultCount === 0 ? (
            <EmptyState title={t('search.noResults', { query: submitted })} />
          ) : (
            <>
              <p className="search-summary" role="status">
                {t('search.foundApprox')} <strong>{resultCount.toLocaleString()}</strong>{' '}
                {t('search.results')}
              </p>
              <ArticleList
                items={items}
                selectedKey={selectedKey}
                onSelect={onSelect}
                query={submitted}
                showSnippet
                restore={point}
              />
              {error && (
                <ErrorState
                  message={t('search.failed', { message: error.message })}
                  onRetry={retry}
                />
              )}
              <div ref={sentinelRef} className="search-sentinel" aria-hidden="true" />
              {(loading || loadingMore) && <Progress />}
            </>
          )}
        </div>
      </div>
      <ArticleInspector
        inline
        open={detailOpen && !!selectedKey}
        hasResults={items.length > 0}
        onClose={closeDetail}
      >
        <ItemDetail
          key={selectedKey}
          itemKey={selectedKey}
          previewItem={items.find((item) => item.key === selectedKey)}
          initialAbstractOpen={point?.key === selectedKey && point?.abstractOpen}
          onDeleted={onItemDeleted}
          onChanged={refresh}
          onDirtyChange={setDetailDirty}
        />
      </ArticleInspector>
    </div>
  );
}
