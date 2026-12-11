import { cache } from 'react';
import { notFound } from 'next/navigation';
import { ItemPage } from '@/components/ItemPage';
import { getOpen, itemPath } from '@/lib/api';
import { commonT, pageMetadata } from '@/lib/page-metadata';

const loadItem = cache(async (key) => {
  return (await getOpen(itemPath(key), {}, { optional: true }))?.item || null;
});

export async function generateMetadata({ params }) {
  const { locale, key } = await params;
  const item = await loadItem(key).catch(() => null);
  const title = item?.fields?.title || commonT(locale, 'seo.siteTitle');
  const description =
    item?.fields?.abstractNote?.slice(0, 200) || commonT(locale, 'seo.libraryDescription');
  return pageMetadata({
    locale,
    title,
    description,
    path: `/items/${key}`,
    type: 'article',
    robots: item ? { index: true, follow: true } : { index: false, follow: true },
  });
}

export default async function ItemRoute({ params }) {
  const { key } = await params;
  const item = await loadItem(key);
  if (!item) notFound();
  return <ItemPage />;
}
