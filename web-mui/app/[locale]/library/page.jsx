import { LibraryView } from '@/components/LibraryView';
import { commonT, pageMetadata } from '@/lib/page-metadata';

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return pageMetadata({
    locale,
    title: commonT(locale, 'seo.libraryTitle'),
    description: commonT(locale, 'seo.libraryDescription'),
    path: '/library',
  });
}

export default function LibraryPage() {
  return <LibraryView />;
}
