export const dynamic = 'force-dynamic';

export default function robots() {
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
  return {
    rules: [
      ...agents.map((userAgent) => ({ userAgent, allow: '/', disallow })),
      { userAgent: 'CCBot', disallow: '/' },
    ],
    sitemap: `${origin}/sitemap.xml`,
  };
}
