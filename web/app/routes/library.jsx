import { LibraryView } from '@/features/library/LibraryView';
import { commonT, metaTags } from '@/lib/page-metadata';

export function meta({ params }) {
  return metaTags({
    locale: params.locale,
    title: commonT(params.locale, 'seo.libraryTitle'),
    description: commonT(params.locale, 'seo.libraryDescription'),
    path: '/library',
  });
}

export default function LibraryRoute() {
  return <LibraryView />;
}
