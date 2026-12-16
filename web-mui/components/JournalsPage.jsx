'use client';

import { Progress } from '@/components/glass/data';
import { Action } from '@/components/glass/actions';
import { Link } from '@/lib/router';
import { BookOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '@/api/client';
import { scopeLabel } from '@/lib/scope';
import { useAsync } from '@/hooks/useAsync';
import { usePageMeta } from '@/hooks/usePageMeta';
import { journalsJsonLd } from '@/lib/seo';
import { useScope } from './scope-provider';
import { PageActions } from './page-actions';
import { JournalShelf } from './JournalShelf';

async function loadJournalCounts(signal) {
  const journals = await api.listJournals({ signal });
  return new Map(journals.map((journal) => [journal.name, journal.itemCount]));
}

export function JournalsPage() {
  const { t } = useTranslation(['journals', 'common']);
  const { scope, journals } = useScope();
  const label = scopeLabel(scope, t);
  const { data, loading, error, refresh } = useAsync(loadJournalCounts, []);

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
