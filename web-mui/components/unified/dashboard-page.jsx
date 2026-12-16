'use client';
import dynamic from 'next/dynamic';

import { EmptyState, Progress } from '@/components/glass/data';
import { ChartSpline } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const DashboardOverview = dynamic(
  () => import('@/components/dashboard/DashboardOverview').then((m) => m.DashboardOverview),
  { loading: () => <Progress /> },
);
const DashboardJournals = dynamic(
  () => import('@/components/dashboard/DashboardJournals').then((m) => m.DashboardJournals),
  { loading: () => <Progress /> },
);
const DashboardTimeline = dynamic(
  () => import('@/components/dashboard/DashboardTimeline').then((m) => m.DashboardTimeline),
  { loading: () => <Progress /> },
);
const DashboardAuthorStats = dynamic(
  () => import('@/components/dashboard/DashboardAuthorStats').then((m) => m.DashboardAuthorStats),
  { loading: () => <Progress /> },
);
const AuthorGraph = dynamic(() => import('@/components/AuthorGraph').then((m) => m.AuthorGraph), {
  loading: () => <Progress />,
});
const MerkleTreeView = dynamic(
  () => import('@/components/MerkleTreeView').then((m) => m.MerkleTreeView),
  { loading: () => <Progress /> },
);
const DASHBOARD_ROUTES = {
  '': DashboardOverview,
  journals: DashboardJournals,
  timeline: DashboardTimeline,
  authors: AuthorGraph,
  'authors/stats': DashboardAuthorStats,
  merkle: MerkleTreeView,
};

export function DashboardPage({ path = [], initialSummary }) {
  const { t } = useTranslation('common');
  const route = path.join('/');
  const Component = DASHBOARD_ROUTES[route];
  if (Component) return <Component initialSummary={initialSummary} />;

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
