export function loader() {
  const origin = process.env.PUBLIC_BASE_URL || 'https://ais-basket.xyz';
  const disallow = [
    '/*/admin',
    '/api/admin',
    '/api/auth',
    '/api/import',
    '/workbench',
    '/*/search',
  ];
  const agents = [
    '*',
    'GPTBot',
    'ChatGPT-User',
    'OAI-SearchBot',
    'PerplexityBot',
    'ClaudeBot',
    'anthropic-ai',
    'Google-Extended',
    'GoogleOther',
    'Bingbot',
  ];
  const rules = [
    ...agents.map(
      (userAgent) =>
        `User-agent: ${userAgent}\nAllow: /\n${disallow.map((path) => `Disallow: ${path}`).join('\n')}`,
    ),
    'User-agent: CCBot\nDisallow: /',
  ];
  return new Response(`${rules.join('\n\n')}\n\nSitemap: ${origin}/sitemap.xml\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
