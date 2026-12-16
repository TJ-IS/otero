import { allowPrivateShell, serverScope } from '@/lib/server-scope';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { ItemPage } from '@/components/ItemPage';
import { getOpen, itemPath } from '@/lib/api';
import { commonT, pageMetadata } from '@/lib/page-metadata';

const loadItem = cache(async (key, scope) => {
  if (scope === 'maintenance') return null;
  return (await getOpen(itemPath(key), { scope, resources: 1 }, { optional: true }))?.item || null;
});

export async function generateMetadata({ params }) {
  const scope = await serverScope();
  const { locale, key } = await params;
  const item = await loadItem(key, scope).catch(() => null);
  const title = item?.fields?.title || commonT(locale, 'seo.siteTitle');
  const description =
    item?.fields?.abstractNote?.slice(0, 200) || commonT(locale, 'seo.libraryDescription');
  return pageMetadata({
    locale,
    title,
    description,
    path: `/items/${key}?scope=${scope}`,
    type: 'article',
    robots: item ? { index: true, follow: true } : { index: false, follow: true },
  });
}

export default async function ItemRoute({ params }) {
  const scope = await serverScope();
  const { key } = await params;
  const item = await loadItem(key, scope);
  if (!item && !(await allowPrivateShell(scope))) notFound();
  return <ItemPage key={key} initialItem={item} initialScope={scope} />;
}
