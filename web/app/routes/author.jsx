import { AuthorPage } from '@/features/authors/AuthorPage';
import { RouteError } from '@/components/RouteError';
import { getOpen } from '@/lib/api';
import { commonT, metaTags } from '@/lib/page-metadata';
import { allowPrivateShell, requestScope, serverCatalog } from '@/lib/server-scope';

async function loadAuthor(id, scope) {
  if (scope === 'maintenance') return null;
  return getOpen(
    `/authors/${encodeURIComponent(id)}/items`,
    { scope, pageSize: 1 },
    { optional: true },
  );
}

export async function loader({ request, params }) {
  if (!/^\d+$/.test(params.id)) throw new Response('Not Found', { status: 404 });
  const catalog = await serverCatalog();
  const scope = requestScope(request, catalog);
  const author = await loadAuthor(params.id, scope).catch(() => null);
  if (!author && !allowPrivateShell(request, scope))
    throw new Response('Not Found', { status: 404 });
  return { author, scope };
}

export function meta({ params, loaderData }) {
  const author = loaderData?.author;
  return metaTags({
    locale: params.locale,
    title: author?.name
      ? commonT(params.locale, 'seo.authorTitle', { name: author.name })
      : commonT(params.locale, 'seo.siteTitle'),
    description: author?.name
      ? commonT(params.locale, 'seo.authorDescription', {
          name: author.name,
          count: author.total || author.items?.length || 0,
        })
      : commonT(params.locale, 'seo.siteDescription'),
    path: `/authors/${params.id}?scope=${loaderData?.scope || 'ais'}`,
    type: 'profile',
    robots: author ? { index: true, follow: true } : { index: false, follow: true },
  });
}

export default function AuthorRoute() {
  return <AuthorPage />;
}

export const ErrorBoundary = RouteError;
