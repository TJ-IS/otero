import { fileURLToPath } from 'node:url';
import path from 'node:path';

const workbench = process.env.OTERO_WORKBENCH_ENABLED === '1';
const goOrigin = process.env.OTERO_GO_ORIGIN || 'http://127.0.0.1:8090';
const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const appModules = path.join(repoRoot, 'web-mui', 'node_modules');

const config = {
  allowedDevOrigins: process.env.PUBLIC_BASE_URL
    ? [new URL(process.env.PUBLIC_BASE_URL).hostname]
    : [],
  experimental: { externalDir: true, ...(workbench ? { proxyTimeout: 180_000 } : {}) },
  distDir: process.env.OTERO_NEXT_DIST_DIR || '.next',
  outputFileTracingRoot: repoRoot,
  webpack(config) {
    // Workbench pages live in ../web/src, but must share this app's React,
    // router and MUI instances. Resolve bare imports from web-mui first.
    config.resolve.modules = [appModules, 'node_modules'];
    config.resolve.alias = {
      ...config.resolve.alias,
      '@/components/ui': path.join(repoRoot, 'web-mui', 'components', 'ui'),
      '@': path.join(repoRoot, 'web', 'src'),
      'react-router': path.join(appModules, 'react-router'),
      'react-router-dom': path.join(appModules, 'react-router-dom'),
      sonner: path.join(repoRoot, 'web-mui', 'components', 'ui', 'sonner.jsx'),
    };
    return config;
  },
  async rewrites() {
    const api = ['api', '.well-known'].map((prefix) => ({
      source: `/${prefix}/:path*`,
      destination: `${goOrigin}/${prefix}/:path*`,
    }));
    api.push({ source: '/health', destination: `${goOrigin}/health` });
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
