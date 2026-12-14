import { notFound, redirect } from 'next/navigation';
import { DocsPage } from '@/components/unified/docs-page';
import { commonT, pageMetadata } from '@/lib/page-metadata';

export async function generateMetadata({ params }) {
  const { locale, path = [] } = await params;
  if (path.length && (path.length > 1 || !['api', 'agents'].includes(path[0]))) notFound();
  const agents = path[0] === 'agents';
  return pageMetadata({
    locale,
    title: commonT(locale, agents ? 'seo.docsAgentsTitle' : 'seo.docsApiTitle'),
    description: commonT(locale, agents ? 'seo.docsAgentsDescription' : 'seo.docsApiDescription'),
    path: agents ? '/docs/agents' : '/docs/api',
  });
}

export default async function DocsRoute({ params }) {
  const { locale, path = [] } = await params;
  if (path.length === 0) redirect(`/${locale}/docs/api`);
  if (path.length > 1 || !['api', 'agents'].includes(path[0])) notFound();
  return <DocsPage path={path} />;
}
