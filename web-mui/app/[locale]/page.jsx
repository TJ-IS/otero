import { ResearchPortal } from '@/components/ResearchPortal';
import { commonT, pageMetadata } from '@/lib/page-metadata';

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return pageMetadata({
    locale,
    title: commonT(locale, 'seo.portalTitle'),
    description: commonT(locale, 'seo.portalDescription'),
    path: '/',
  });
}

export default function LocaleHome() {
  return <ResearchPortal />;
}
