'use client';

import { Progress } from '@/components/glass/data';
import { Action } from '@/components/glass/actions';
import { Link } from '@/lib/router';
import { BookOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { openURL } from '@/lib/api';
import { useAsync } from '@/hooks/useAsync';
import { usePageMeta } from '@/hooks/usePageMeta';
import { journalsJsonLd } from '@/lib/seo';
import { JOURNAL_META } from '@/lib/journal-meta';
import { PageActions } from './page-actions';
import { JournalShelf } from './JournalShelf';

async function loadJournalCounts(signal) {
  const response = await fetch(openURL('/journals'), { signal });
  if (!response.ok) throw new Error(response.statusText);
  const { journals } = await response.json();
  return new Map(journals.map((journal) => [journal.name, journal.itemCount]));
}

export function JournalsPage() {
  const { t } = useTranslation(['journals', 'common']);
  const { data, loading, error, refresh } = useAsync(loadJournalCounts, []);

  usePageMeta({
    title: t('common:seo.journalsTitle'),
    description: t('common:seo.journalsDescription'),
    canonicalPath: '/journals',
    jsonLd: journalsJsonLd(),
  });

  return (
    <div className="page journals-page">
      <PageActions>
        <Action asChild size="sm" className="browse-library">
          <Link to="/library">
            <BookOpen aria-hidden />
            {t('browseLibrary')}
          </Link>
        </Action>
      </PageActions>
      <header className="journals-header">
        <h1>{t('common:nav.journals')}</h1>
        <p>{t('collection', { count: JOURNAL_META.length })}</p>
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
