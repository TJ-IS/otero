import { SearchPage } from '@/components/SearchPage';
import { commonT, pageMetadata } from '@/lib/page-metadata';

export async function generateMetadata({ params, searchParams }) {
  const { locale } = await params;
  const hasQuery = Object.keys((await searchParams) || {}).length > 0;
  return pageMetadata({
    locale,
    title: commonT(locale, 'seo.searchTitle'),
    description: commonT(locale, 'seo.searchDescription'),
    path: '/search',
    robots: hasQuery ? { index: false, follow: true } : { index: true, follow: true },
  });
}

export default function SearchRoute() {
  return <SearchPage />;
}
