import { SearchPage } from '@/features/search/SearchPage';
import { commonT, metaTags } from '@/lib/page-metadata';

export function meta({ params, location }) {
  const hasQuery = new URLSearchParams(location.search).size > 0;
  return metaTags({
    locale: params.locale,
    title: commonT(params.locale, 'seo.searchTitle'),
    description: commonT(params.locale, 'seo.searchDescription'),
    path: '/search',
    robots: hasQuery ? { index: false, follow: true } : { index: true, follow: true },
  });
}

export default function SearchRoute() {
  return <SearchPage />;
}
