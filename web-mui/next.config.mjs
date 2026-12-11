import { fileURLToPath } from 'node:url';
import path from 'node:path';

const goOrigin = process.env.OTERO_GO_ORIGIN || 'http://127.0.0.1:8090';
const appRoot = fileURLToPath(new URL('.', import.meta.url));
const appModules = path.join(appRoot, 'node_modules');

const config = {
  allowedDevOrigins: process.env.PUBLIC_BASE_URL
    ? [new URL(process.env.PUBLIC_BASE_URL).hostname]
    : [],
  output: 'standalone',
  experimental: { proxyTimeout: 180_000 },
  distDir: process.env.OTERO_NEXT_DIST_DIR || '.next',
  outputFileTracingRoot: appRoot,
  webpack(config) {
    config.resolve.modules = [appModules, 'node_modules'];
    config.resolve.alias = {
      ...config.resolve.alias,
      '@': appRoot,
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
};

export default config;
