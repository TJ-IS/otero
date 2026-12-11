import { getOpen, itemPath } from '../lib/api';

export const dynamic = 'force-dynamic';

export default async function sitemap() {
  const origin = process.env.PUBLIC_BASE_URL || 'https://ais-basket.xyz';
  const paths = ['/', '/library', '/journals', '/dashboard', '/docs/api', '/docs/agents'];
  const latest = await getOpen('/articles', { pageSize: 100 }).catch(() => null);
  return [
    ...paths.map((path) => ({ url: new URL(path, origin).href })),
    ...(latest?.items || []).map(({ key }) => ({ url: new URL(itemPath(key), origin).href })),
  ];
}
