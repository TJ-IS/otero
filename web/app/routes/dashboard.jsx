import { DashboardPage } from '@/features/dashboard/dashboard-page';
import { RouteError } from '@/components/RouteError';
import { getOpen } from '@/lib/api';
import { commonT, metaTags } from '@/lib/page-metadata';
import { requestScope, serverCatalog } from '@/lib/server-scope';

const DASHBOARD_ROUTES = new Set([
  '',
  'journals',
  'timeline',
  'authors',
  'authors/stats',
  'merkle',
]);

function routePath(params) {
  return String(params['*'] || '')
    .split('/')
    .filter(Boolean)
    .join('/');
}

export function shouldRevalidate({ currentUrl, nextUrl, defaultShouldRevalidate }) {
  // View selections are resolved by the dashboard, independently of its SSR summary.
  if (
    currentUrl.pathname === nextUrl.pathname &&
    currentUrl.searchParams.get('scope') === nextUrl.searchParams.get('scope') &&
    currentUrl.search !== nextUrl.search
  )
    return false;
  return defaultShouldRevalidate;
}

export async function loader({ request, params }) {
  const route = routePath(params);
  if (!DASHBOARD_ROUTES.has(route)) throw new Response('Not Found', { status: 404 });
  if (route) return { path: route.split('/'), initialSummary: null };

  const catalog = await serverCatalog();
  const scope = requestScope(request, catalog);
  const summary =
    scope === 'maintenance'
      ? null
      : await getOpen('/stats/overview', { scope }, { withTimestamp: true }).catch(() => null);
  return {
    path: [],
    initialSummary: summary && { ...summary, scope },
  };
}

export function meta({ params }) {
  const route = routePath(params);
  const suffix = route ? `/${route}` : '';
  return metaTags({
    locale: params.locale,
    title: commonT(params.locale, 'seo.dashboardTitle'),
    description: commonT(params.locale, 'seo.dashboardDescription'),
    path: `/dashboard${suffix}`,
  });
}

export default function DashboardRoute({ loaderData }) {
  return <DashboardPage path={loaderData.path} initialSummary={loaderData.initialSummary} />;
}

export const ErrorBoundary = RouteError;
