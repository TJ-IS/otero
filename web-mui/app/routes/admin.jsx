import { AdminPage } from '@/components/unified/admin-page';
import { RouteError } from '@/components/RouteError';
import { commonT, metaTags } from '@/lib/page-metadata';

const ADMIN_ROUTES = new Set(['', 'accounts', 'logs', 'duplicates', 'reconcile', 'trash']);

function routePath(params) {
  return String(params['*'] || '')
    .split('/')
    .filter(Boolean)
    .join('/');
}

export function loader({ params }) {
  const route = routePath(params);
  if (!ADMIN_ROUTES.has(route)) throw new Response('Not Found', { status: 404 });
  return { path: route ? route.split('/') : [] };
}

export function meta({ params }) {
  const route = routePath(params);
  const suffix = route ? `/${route}` : '';
  return metaTags({
    locale: params.locale,
    title: commonT(params.locale, 'seo.adminTitle'),
    description: commonT(params.locale, 'seo.adminDescription'),
    path: `/admin${suffix}`,
    robots: { index: false, follow: false },
  });
}

export default function AdminRoute({ loaderData }) {
  return <AdminPage path={loaderData.path} />;
}

export const ErrorBoundary = RouteError;
