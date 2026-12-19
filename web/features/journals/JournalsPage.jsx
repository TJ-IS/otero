import { Progress } from '@/components/glass/data';
import { Action } from '@/components/glass/actions';
import { Link } from '@/lib/router';
import { BookOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useMemo } from 'react';
import { scopeLabel } from '@/lib/scope';
import { useStats, StatsRefresh } from '@/features/dashboard/stats';
import { usePageMeta } from '@/hooks/usePageMeta';
import { journalsJsonLd } from '@/lib/seo';
import { useScope } from '@/components/scope-provider';
import { PageActions } from '@/components/page-actions';
import { JournalShelf } from './JournalShelf';

export function JournalsPage() {
  const { t } = useTranslation(['journals', 'common']);
  const { scope, journals } = useScope();
  const label = scopeLabel(scope, t);
  const stats = useStats('/api/journals');
  const { loading, error, refresh } = stats;
  const data = useMemo(
    () => new Map(stats.data?.journals?.map((j) => [j.name, j.itemCount])),
    [stats.data],
  );

  usePageMeta({
    title: t('common:seo.journalsTitle'),
    description: t('common:seo.journalsDescription'),
    canonicalPath: '/journals',
    jsonLd: journalsJsonLd(journals, label, scope.code),
  });

  return (
    <div className="page journals-page">
      <PageActions>
        <Action asChild size="sm" className="browse-library">
          <Link to="/library" aria-label={t('browseLibrary')}>
            <BookOpen aria-hidden />
            <span>{t('browseLibrary')}</span>
          </Link>
        </Action>
      </PageActions>
      <header className="journals-header">
        <h1>{t('common:nav.journals')}</h1>
        <p>{t('collection', { scope: label, count: journals.length })}</p>
        <StatsRefresh queries={[stats]} />
      </header>
      {loading && <Progress />}
      {error && !loading && (
        <div className="journal-error" role="alert">
          {t('loadFailed')}
          <Action size="sm" onClick={refresh}>
            {t('common:retry')}
          </Action>
        </div>
      )}
      <JournalShelf counts={data} loading={loading} />
    </div>
  );
}
