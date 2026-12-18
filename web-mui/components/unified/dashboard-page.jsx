'use client';

import { lazy, Suspense } from 'react';
import { EmptyState, Progress } from '@/components/glass/data';
import { ChartSpline } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const DashboardOverview = lazy(() =>
  import('@/components/dashboard/DashboardOverview').then((m) => ({
    default: m.DashboardOverview,
  })),
);
const DashboardJournals = lazy(() =>
  import('@/components/dashboard/DashboardJournals').then((m) => ({
    default: m.DashboardJournals,
  })),
);
const DashboardTimeline = lazy(() =>
  import('@/components/dashboard/DashboardTimeline').then((m) => ({
    default: m.DashboardTimeline,
  })),
);
const DashboardAuthorStats = lazy(() =>
  import('@/components/dashboard/DashboardAuthorStats').then((m) => ({
    default: m.DashboardAuthorStats,
  })),
);
const AuthorGraph = lazy(() =>
  import('@/components/AuthorGraph').then((m) => ({ default: m.AuthorGraph })),
);
const MerkleTreeView = lazy(() =>
  import('@/components/MerkleTreeView').then((m) => ({ default: m.MerkleTreeView })),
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
  if (Component)
    return (
      <Suspense fallback={<Progress />}>
        <Component initialSummary={initialSummary} />
      </Suspense>
    );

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
