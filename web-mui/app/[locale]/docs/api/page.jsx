import { OpenApiDocsPage } from '@/components/OpenApiDocsPage';
import { commonT, pageMetadata } from '@/lib/page-metadata';

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return pageMetadata({
    locale,
    title: commonT(locale, 'seo.docsApiTitle'),
    description: commonT(locale, 'seo.docsApiDescription'),
    path: '/docs/api',
  });
}
export default function ApiRoute() {
  return <OpenApiDocsPage />;
}
