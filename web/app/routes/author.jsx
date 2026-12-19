import { AuthorPage, authorPageNumber } from '@/features/authors/AuthorPage';
import { RouteError } from '@/components/RouteError';
import { getOpen } from '@/lib/api';
import { commonT, metaTags } from '@/lib/page-metadata';
import { allowPrivateShell, requestScope, serverCatalog } from '@/lib/server-scope';

async function loadAuthor(id, scope, page, privateShell) {
  if (scope === 'maintenance') return null;
  const author = await getOpen(
    `/authors/${encodeURIComponent(id)}/items`,
    { scope, page, pageSize: privateShell ? 1 : 50 },
    { optional: true },
  );
  if (!author) return null;
  // The profile rows need bibliographic labels, not abstracts or attachment metadata.
  const items = author.items.map(({ key, fields, creators }) => {
    const { title, publicationTitle, proceedingsTitle, date } = fields;
    return { key, fields: { title, publicationTitle, proceedingsTitle, date }, creators };
  });
  return { ...author, items };
}

export async function loader({ request, params }) {
  if (!/^\d+$/.test(params.id)) throw new Response('Not Found', { status: 404 });
  const catalog = await serverCatalog();
  const scope = requestScope(request, catalog);
  const page = authorPageNumber(new URL(request.url).searchParams);
  const privateShell = allowPrivateShell(request, scope);
  const author = await loadAuthor(params.id, scope, page, privateShell).catch(() => null);
  if (!author && !privateShell) throw new Response('Not Found', { status: 404 });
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

export default function AuthorRoute({ loaderData }) {
  return <AuthorPage initialAuthor={loaderData.author} initialScope={loaderData.scope} />;
}

export const ErrorBoundary = RouteError;
