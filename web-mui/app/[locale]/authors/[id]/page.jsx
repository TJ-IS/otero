import { allowPrivateShell, serverScope } from '@/lib/server-scope';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { AuthorPage } from '@/components/AuthorPage';
import { getOpen } from '@/lib/api';
import { commonT, pageMetadata } from '@/lib/page-metadata';

const loadAuthor = cache(async (id, scope) => {
  if (scope === 'maintenance') return null;
  return getOpen(
    `/authors/${encodeURIComponent(id)}/items`,
    { scope, pageSize: 1 },
    { optional: true },
  );
});

export async function generateMetadata({ params }) {
  const scope = await serverScope();
  const { locale, id } = await params;
  const author = await loadAuthor(id, scope).catch(() => null);
  return pageMetadata({
    locale,
    title: author?.name
      ? commonT(locale, 'seo.authorTitle', { name: author.name })
      : commonT(locale, 'seo.siteTitle'),
    description: author?.name
      ? commonT(locale, 'seo.authorDescription', {
          name: author.name,
          count: author.total || author.items?.length || 0,
        })
      : commonT(locale, 'seo.siteDescription'),
    path: `/authors/${id}?scope=${scope}`,
    type: 'profile',
    robots: author ? { index: true, follow: true } : { index: false, follow: true },
  });
}

export default async function AuthorRoute({ params }) {
  const scope = await serverScope();
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const author = await loadAuthor(id, scope);
  if (!author && !(await allowPrivateShell(scope))) notFound();
  return <AuthorPage />;
}
