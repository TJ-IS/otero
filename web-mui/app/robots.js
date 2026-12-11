export default function robots() {
  const origin = process.env.PUBLIC_BASE_URL || 'https://ais-basket.xyz';
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/auth/', '/search'] },
    sitemap: `${origin}/sitemap.xml`,
  };
}
