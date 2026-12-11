import { JournalsPage } from '@/components/JournalsPage';
import { commonT, pageMetadata } from '@/lib/page-metadata';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return pageMetadata({
    locale,
    title: commonT(locale, 'seo.journalsTitle'),
    description: commonT(locale, 'seo.journalsDescription'),
    path: '/journals',
  });
}

export default function JournalsRoute() {
  return <JournalsPage />;
}
