import { OpenApiDocsPage } from '@/features/docs/OpenApiDocsPage';
import { commonT, metaTags } from '@/lib/page-metadata';

export function meta({ params }) {
  return metaTags({
    locale: params.locale,
    title: commonT(params.locale, 'seo.docsApiTitle'),
    description: commonT(params.locale, 'seo.docsApiDescription'),
    path: '/docs/api',
  });
}

export default function ApiRoute() {
  return <OpenApiDocsPage />;
}
