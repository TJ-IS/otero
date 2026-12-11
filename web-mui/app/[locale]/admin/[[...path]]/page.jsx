import { notFound } from 'next/navigation';
import { AdminPage } from '@/components/unified/admin-page';
import { commonT, pageMetadata } from '@/lib/page-metadata';

const ADMIN_ROUTES = new Set(['', 'accounts', 'logs', 'duplicates', 'reconcile', 'trash']);

export async function generateMetadata({ params }) {
  const { locale, path = [] } = await params;
  if (!ADMIN_ROUTES.has(path.join('/'))) notFound();
  const suffix = path.length ? `/${path.join('/')}` : '';
  return pageMetadata({
    locale,
    title: commonT(locale, 'seo.adminTitle'),
    description: commonT(locale, 'seo.adminDescription'),
    path: `/admin${suffix}`,
    robots: { index: false, follow: false },
  });
}

export default async function AdminRoute({ params }) {
  const { path = [] } = await params;
  if (!ADMIN_ROUTES.has(path.join('/'))) notFound();
  return <AdminPage path={path} />;
}
