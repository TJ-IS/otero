import { lazy, Suspense } from 'react';
import { EmptyState, Progress } from '@/components/glass/data';
import { ChartSpline } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useStats } from './stats';
import { DashboardOverview } from './DashboardOverview';
import { DashboardTimeline } from './DashboardTimeline';

const DashboardJournals = lazy(() =>
  import('@/features/dashboard/DashboardJournals').then((m) => ({
    default: m.DashboardJournals,
  })),
);
const DashboardAuthorStats = lazy(() =>
  import('@/features/dashboard/DashboardAuthorStats').then((m) => ({
    default: m.DashboardAuthorStats,
  })),
);
const AuthorGraph = lazy(() =>
  import('@/features/authors/AuthorGraph').then((m) => ({ default: m.AuthorGraph })),
);
const MerkleTreeView = lazy(() =>
  import('@/features/dashboard/MerkleTreeView').then((m) => ({ default: m.MerkleTreeView })),
);
const DASHBOARD_ROUTES = {
  '': DashboardOverview,
  timeline: DashboardTimeline,
  authors: AuthorGraph,
  merkle: MerkleTreeView,
};

// Commit the data hook while the chart bundle is still loading.
function StatisticsPage({ endpoint, View }) {
  const stats = useStats(endpoint);
  return (
    <Suspense fallback={<Progress />}>
      <View stats={stats} />
    </Suspense>
  );
}

export function DashboardPage({ path = [], initialSummary, initialTimeline }) {
  const { t } = useTranslation('common');
  const route = path.join('/');
  if (route === 'journals')
    return <StatisticsPage endpoint="/api/stats/journals" View={DashboardJournals} />;
  if (route === 'authors/stats')
    return (
      <StatisticsPage
        endpoint="/api/authors/analytics?topN=25&coreN=5"
        View={DashboardAuthorStats}
      />
    );
  const Component = DASHBOARD_ROUTES[route];
  if (Component)
    return (
      <Suspense fallback={<Progress />}>
        <Component initialSummary={initialSummary} initialTimeline={initialTimeline} />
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
