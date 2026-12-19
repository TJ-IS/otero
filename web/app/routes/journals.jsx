import { JournalsPage } from '@/features/journals/JournalsPage';
import { commonT, metaTags } from '@/lib/page-metadata';

export function meta({ params }) {
  return metaTags({
    locale: params.locale,
    title: commonT(params.locale, 'seo.journalsTitle'),
    description: commonT(params.locale, 'seo.journalsDescription'),
    path: '/journals',
  });
}

export default function JournalsRoute() {
  return <JournalsPage />;
}
