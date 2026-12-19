import { ItemPage } from '@/features/reader/ItemPage';
import { RouteError } from '@/components/RouteError';
import { getOpen, itemPath } from '@/lib/api';
import { commonT, metaTags } from '@/lib/page-metadata';
import { allowPrivateShell, requestScope, serverCatalog } from '@/lib/server-scope';

async function loadItem(key, scope) {
  if (scope === 'maintenance') return null;
  return (await getOpen(itemPath(key), { scope, resources: 1 }, { optional: true }))?.item || null;
}

export async function loader({ request, params }) {
  const catalog = await serverCatalog();
  const scope = requestScope(request, catalog);
  const item = await loadItem(params.key, scope).catch(() => null);
  if (!item && !allowPrivateShell(request, scope)) throw new Response('Not Found', { status: 404 });
  return { key: params.key, item, scope };
}

export function meta({ params, loaderData }) {
  const item = loaderData?.item;
  return metaTags({
    locale: params.locale,
    title: item?.fields?.title || commonT(params.locale, 'seo.siteTitle'),
    description:
      item?.fields?.abstractNote?.slice(0, 200) || commonT(params.locale, 'seo.libraryDescription'),
    path: `/items/${params.key}?scope=${loaderData?.scope || 'ais'}`,
    type: 'article',
    robots: item ? { index: true, follow: true } : { index: false, follow: true },
  });
}

export default function ItemRoute({ loaderData }) {
  return (
    <ItemPage key={loaderData.key} initialItem={loaderData.item} initialScope={loaderData.scope} />
  );
}

export const ErrorBoundary = RouteError;
