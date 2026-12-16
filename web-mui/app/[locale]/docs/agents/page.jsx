import { AgentsMdPage } from '@/components/AgentsMdPage';
import { commonT, pageMetadata } from '@/lib/page-metadata';
import { headers } from 'next/headers';
import { Suspense } from 'react';
import { getOpen } from '@/lib/api';
import { Progress } from '@/components/glass/data';

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return pageMetadata({
    locale,
    title: commonT(locale, 'seo.docsAgentsTitle'),
    description: commonT(locale, 'seo.docsAgentsDescription'),
    path: '/docs/agents',
  });
}
async function SkillDocument() {
  const request = await headers();
  const host = request.get('x-forwarded-host') || request.get('host');
  const proto = request.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
  const source = await getOpen(
    '/SKILL.md',
    {},
    { text: true, headers: { 'x-forwarded-host': host, 'x-forwarded-proto': proto } },
  ).catch(() => null);
  return <AgentsMdPage initialSource={source} />;
}
export default function AgentsRoute() {
  return (
    <Suspense fallback={<Progress />}>
      <SkillDocument />
    </Suspense>
  );
}
