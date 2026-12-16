import { getOpen, itemPath } from '../lib/api';

export const dynamic = 'force-dynamic';

export default async function sitemap() {
  const origin = process.env.PUBLIC_BASE_URL || 'https://ais-basket.xyz';
  const paths = ['/library', '/journals', '/dashboard', '/docs/api', '/docs/agents'];
  const locales = ['en', 'zh-CN'];
  const localized = (locale, path) => new URL(`/${locale}${path}`, origin).href;
  const alternates = (path) => ({
    languages: Object.fromEntries(locales.map((locale) => [locale, localized(locale, path)])),
  });
  const latest = await getOpen('/articles', { scope: 'all', pageSize: 100 }).catch(() => null);
  return [
    ...paths.flatMap((path) =>
      locales.map((locale) => ({
        url: localized(locale, path),
        ...alternates(path),
      })),
    ),
    ...(latest?.items || []).flatMap(({ key }) =>
      locales.map((locale) => ({
        url: localized(locale, itemPath(key) + '?scope=all'),
        ...alternates(itemPath(key) + '?scope=all'),
      })),
    ),
  ];
}
