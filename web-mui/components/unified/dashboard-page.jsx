'use client';

import { EmptyState } from '@/components/glass/data';
import { DashboardOverview } from '@/components/dashboard/DashboardOverview';
import { DashboardJournals } from '@/components/dashboard/DashboardJournals';
import { DashboardTimeline } from '@/components/dashboard/DashboardTimeline';
import { DashboardAuthorStats } from '@/components/dashboard/DashboardAuthorStats';
import { AuthorGraph } from '@/components/AuthorGraph';
import { MerkleTreeView } from '@/components/MerkleTreeView';
import { ChartSpline } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const DASHBOARD_ROUTES = {
  '': DashboardOverview,
  journals: DashboardJournals,
  timeline: DashboardTimeline,
  authors: AuthorGraph,
  'authors/stats': DashboardAuthorStats,
  merkle: MerkleTreeView,
};

export function DashboardPage({ path = [] }) {
  const { t } = useTranslation('common');
  const route = path.join('/');
  const Component = DASHBOARD_ROUTES[route];
  if (Component) return <Component />;

  return (
    <div className="page">
      <EmptyState
        className="page-state"
        icon={ChartSpline}
        title={t('notFound.title')}
        description={t('notFound.body')}
      />
    </div>
  );
}
