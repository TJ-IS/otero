import { notFound } from 'next/navigation';
import { DashboardPage } from '@/components/unified/dashboard-page';
import { commonT, pageMetadata } from '@/lib/page-metadata';

const DASHBOARD_ROUTES = new Set([
  '',
  'journals',
  'timeline',
  'authors',
  'authors/stats',
  'merkle',
]);

export async function generateMetadata({ params }) {
  const { locale, path = [] } = await params;
  if (!DASHBOARD_ROUTES.has(path.join('/'))) notFound();
  const suffix = path.length ? `/${path.join('/')}` : '';
  return pageMetadata({
    locale,
    title: commonT(locale, 'seo.dashboardTitle'),
    description: commonT(locale, 'seo.dashboardDescription'),
    path: `/dashboard${suffix}`,
  });
}

export default async function DashboardRoute({ params }) {
  const { path = [] } = await params;
  if (!DASHBOARD_ROUTES.has(path.join('/'))) notFound();
  return <DashboardPage path={path} />;
}
