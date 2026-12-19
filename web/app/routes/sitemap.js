import { getOpen, itemPath } from '@/lib/api';

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export async function loader() {
  const origin = process.env.PUBLIC_BASE_URL || 'https://ais-basket.xyz';
  const paths = ['/library', '/journals', '/dashboard', '/docs/api', '/docs/agents'];
  const locales = ['en', 'zh-CN'];
  const localized = (locale, path) => new URL(`/${locale}${path}`, origin).href;
  const latest = await getOpen('/articles', { scope: 'all', pageSize: 100 }).catch(() => null);
  const entries = [
    ...paths.flatMap((path) => locales.map((locale) => ({ locale, path }))),
    ...(latest?.items || []).flatMap(({ key }) =>
      locales.map((locale) => ({ locale, path: `${itemPath(key)}?scope=all` })),
    ),
  ];
  const urls = entries
    .map(({ locale, path }) => {
      const alternates = locales
        .map(
          (alternate) =>
            `<xhtml:link rel="alternate" hreflang="${alternate}" href="${escapeXml(localized(alternate, path))}"/>`,
        )
        .join('');
      return `<url><loc>${escapeXml(localized(locale, path))}</loc>${alternates}</url>`;
    })
    .join('');
  const body = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls}</urlset>`;
  return new Response(body, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
}
