import { lazy, Suspense } from 'react';
import { EmptyState, Progress } from '@/components/glass/data';
import { ChartSpline } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const DashboardOverview = lazy(() =>
  import('@/features/dashboard/DashboardOverview').then((m) => ({
    default: m.DashboardOverview,
  })),
);
const DashboardJournals = lazy(() =>
  import('@/features/dashboard/DashboardJournals').then((m) => ({
    default: m.DashboardJournals,
  })),
);
const DashboardTimeline = lazy(() =>
  import('@/features/dashboard/DashboardTimeline').then((m) => ({
    default: m.DashboardTimeline,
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
