import { AgentsMdPage } from '@/features/docs/AgentsMdPage';
import { getOpen } from '@/lib/api';
import { commonT, metaTags } from '@/lib/page-metadata';

export function meta({ params }) {
  return metaTags({
    locale: params.locale,
    title: commonT(params.locale, 'seo.docsAgentsTitle'),
    description: commonT(params.locale, 'seo.docsAgentsDescription'),
    path: '/docs/agents',
  });
}

export async function loader({ request }) {
  const url = new URL(request.url);
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || url.host;
  const proto =
    request.headers.get('x-forwarded-proto') || (url.protocol === 'https:' ? 'https' : 'http');
  const source = await getOpen(
    '/SKILL.md',
    {},
    {
      text: true,
      headers: { 'x-forwarded-host': host, 'x-forwarded-proto': proto },
    },
  ).catch(() => null);
  return { source };
}

export default function AgentsRoute({ loaderData }) {
  return <AgentsMdPage initialSource={loaderData.source} />;
}
