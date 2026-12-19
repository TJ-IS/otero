import { GlassSymbol, Progress, EmptyState, ErrorState } from '@/components/glass/data';
import { Action } from '@/components/glass/actions';
import { PageButtons } from '@/components/glass/toolbar';
import { memo } from 'react';
import { useParams, Link, useSearchParams } from '@/lib/router';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, FileText, UserRound } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useScope } from '@/components/scope-provider';
import { useBrowseReturn } from '@/components/browse-history';
import { api } from '@/api/client';
import { useAsync } from '@/hooks/useAsync';
import { usePageMeta } from '@/hooks/usePageMeta';
import { personJsonLd } from '@/lib/seo';
import { ArticleRow } from '@/features/library/ArticleRow';
import { PageHeader } from '@/components/PageHeader';

export function authorPageNumber(params) {
  return Math.min(2147483647, Math.max(1, Number.parseInt(params.get('page'), 10) || 1));
}

export const AuthorPage = memo(function AuthorPage({ initialAuthor, initialScope }) {
  const { ready, canEdit } = useAuth();
  const { scope } = useScope();
  const { id } = useParams();
  useBrowseReturn();
  const { t } = useTranslation(['item', 'common']);

  const [params, setParams] = useSearchParams();
  const page = authorPageNumber(params);
  const reuse =
    !canEdit &&
    initialScope === scope.code &&
    initialAuthor?.id === Number(id) &&
    initialAuthor.page === page &&
    initialAuthor.pageSize === 50;
  const graphParams = new URLSearchParams(params);
  graphParams.delete('page');
  const { data, error, loading, refresh } = useAsync(
    (signal) => api.getAuthor(id, { signal, page }),
    [id, page],
    { initialData: reuse ? initialAuthor : null, enabled: ready },
  );

  usePageMeta({
    title: data?.name
      ? t('common:seo.authorTitle', { name: data.name })
      : t('common:seo.siteTitle'),
    description: data?.name
      ? t('common:seo.authorDescription', {
          name: data.name,
          count: data.total ?? data.items?.length ?? 0,
        })
      : t('common:seo.siteDescription'),
    canonicalPath: id ? `/authors/${id}` : '/',
    robots: !loading && (error || !data) ? 'noindex, follow' : 'index, follow',
    ogType: 'profile',
    jsonLd: data ? personJsonLd(data) : null,
  });

  return (
    <div className="page author-page">
      {(loading || (!ready && !data)) && <Progress />}

      {error && (
        <ErrorState
          onRetry={refresh}
          message={t('common:loadFailed', { message: error.message })}
          action={
            <Action size="sm" asChild>
              <Link to={`/dashboard/authors?${graphParams}`}>
                <ArrowLeft className="size-4" />
                {t('page.backToGraph')}
              </Link>
            </Action>
          }
        />
      )}

      {data && (
        <>
          <div className="author-profile">
            <GlassSymbol className="author-avatar">
              <UserRound size={28} strokeWidth={1.55} />
            </GlassSymbol>
            <PageHeader
              className="author-header"
              title={data.name}
              description={t('page.totalPapers', { count: data.total ?? data.items.length })}
              actions={
                <Action size="sm" asChild>
                  <Link to={`/dashboard/authors?${graphParams}`}>
                    <ArrowLeft className="size-4" />
                    {t('page.backToGraph')}
                  </Link>
                </Action>
              }
            />
          </div>

          {data.items.length === 0 ? (
            <EmptyState className="page-state" icon={FileText} title={t('page.noPapers')} />
          ) : (
            <div className="list">
              {data.items.map((item) => (
                <ArticleRow key={item.key} item={item} />
              ))}
            </div>
          )}
          {data.totalPages > 1 && (
            <div className="panel-footer">
              <PageButtons
                label={`${page} / ${data.totalPages}`}
                page={page}
                totalPages={data.totalPages}
                loading={loading}
                onChange={(next) => {
                  const q = new URLSearchParams(params);
                  q.set('page', next);
                  setParams(q, { replace: false });
                }}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
});
