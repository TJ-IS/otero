'use client';

import { GlassSymbol, Progress, EmptyState, ErrorState } from '@/components/glass/data';
import { Action } from '@/components/glass/actions';
import { memo } from 'react';
import { useParams, Link } from '@/lib/router';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, FileText, UserRound } from 'lucide-react';
import { useBrowseReturn } from './browse-history';
import { api } from '@/api/client';
import { useAsync } from '@/hooks/useAsync';
import { usePageMeta } from '@/hooks/usePageMeta';
import { personJsonLd } from '@/lib/seo';
import { ArticleRow } from './ArticleRow';
import { PageHeader } from './PageHeader';

export const AuthorPage = memo(function AuthorPage() {
  const { id } = useParams();
  useBrowseReturn();
  const { t } = useTranslation(['item', 'common']);

  const { data, error, loading } = useAsync((signal) => api.getAuthor(id, { signal }), [id]);

  usePageMeta({
    title: data?.name
      ? t('common:seo.authorTitle', { name: data.name })
      : t('common:seo.siteTitle'),
    description: data?.name
      ? t('common:seo.authorDescription', { name: data.name, count: data.items?.length || 0 })
      : t('common:seo.siteDescription'),
    canonicalPath: id ? `/authors/${id}` : '/',
    robots: !loading && (error || !data) ? 'noindex, follow' : 'index, follow',
    ogType: 'profile',
    jsonLd: data ? personJsonLd(data) : null,
  });

  return (
    <div className="page author-page">
      {loading && <Progress />}

      {error && (
        <ErrorState
          message={t('common:loadFailed', { message: error.message })}
          action={
            <Action size="sm" asChild>
              <Link to="/dashboard/authors">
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
              description={t('page.totalPapers', { count: data.items.length })}
              actions={
                <Action size="sm" asChild>
                  <Link to="/dashboard/authors">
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
        </>
      )}
    </div>
  );
});
