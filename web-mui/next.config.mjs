import { fileURLToPath } from 'node:url';

const workbench = process.env.OTERO_WORKBENCH_ENABLED === '1';
const goOrigin = process.env.OTERO_GO_ORIGIN || 'http://127.0.0.1:8090';

const config = {
  allowedDevOrigins: process.env.PUBLIC_BASE_URL
    ? [new URL(process.env.PUBLIC_BASE_URL).hostname]
    : [],
  ...(workbench ? { experimental: { proxyTimeout: 180_000 } } : {}),
  distDir: process.env.OTERO_NEXT_DIST_DIR || '.next',
  outputFileTracingRoot: fileURLToPath(new URL('..', import.meta.url)),
  async rewrites() {
    const api = ['api', '.well-known'].map((prefix) => ({
      source: `/${prefix}/:path*`,
      destination: `${goOrigin}/${prefix}/:path*`,
    }));
    api.push({ source: '/health', destination: `${goOrigin}/health` });
    if (workbench)
      api.push({ source: '/workbench/:path*', destination: `${goOrigin}/workbench/:path*` });
    return api;
  },
  async redirects() {
    return [
      { source: '/docs', destination: '/docs/api', permanent: false },
      ...(workbench
        ? [
            { source: '/admin/:path*', destination: '/workbench/admin/:path*', permanent: false },
            {
              source: '/dashboard/:path(journals|timeline|authors|merkle)/:rest*',
              destination: '/workbench/dashboard/:path/:rest*',
              permanent: false,
            },
          ]
        : []),
    ];
  },
};

export default config;
