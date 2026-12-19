import { useTranslation } from 'react-i18next';
import { Network } from 'lucide-react';
import { Link, useSearchParams } from '@/lib/router';
import { Action } from '@/components/glass/actions';
import { AnalysisHeader, QueryStatus } from './workspace';
import { AuthorAnalyticsPanel } from './AuthorAnalyticsPanel';
import { useStats } from './stats';

export function DashboardAuthorStats() {
  const { t } = useTranslation('dashboard');
  const query = useStats('/api/authors/analytics?topN=25&coreN=5');
  const [params] = useSearchParams();
  const graph = new URLSearchParams(params);
  for (const field of ['view', 'journal', 'author', 'graphJournal']) graph.delete(field);
  if (params.has('graphJournal')) graph.set('journal', params.get('graphJournal'));
  if (!graph.has('node') && params.has('author')) graph.set('node', params.get('author'));
  return (
    <>
      <AnalysisHeader title={t('authors.statsTitle')} queries={[query]}>
        <Action compact asChild title={t('authors.backToGraph')}>
          <Link to={`/dashboard/authors?${graph}`} aria-label={t('authors.backToGraph')}>
            <Network />
          </Link>
        </Action>
      </AnalysisHeader>
      <QueryStatus query={query} />
      {query.data && <AuthorAnalyticsPanel data={query.data} />}
    </>
  );
}
