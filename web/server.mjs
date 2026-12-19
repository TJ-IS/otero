import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.env.NODE_ENV ??= 'production';

const [
  { createRequestHandler },
  { default: compression },
  { default: express },
  { default: httpProxy },
] = await Promise.all([
  import('@react-router/express'),
  import('compression'),
  import('express'),
  import('http-proxy'),
]);

const appRoot = path.dirname(fileURLToPath(import.meta.url));
const goOrigin = process.env.OTERO_GO_ORIGIN || 'http://127.0.0.1:8090';
const port = Number(process.env.PORT) || 3100;
const host = process.env.HOST || '0.0.0.0';
const buildPath = path.resolve(appRoot, 'build/server/index.js');
const build = await import(pathToFileURL(buildPath).href);
const assetsDirectory = path.isAbsolute(build.assetsBuildDirectory)
  ? build.assetsBuildDirectory
  : path.resolve(appRoot, build.assetsBuildDirectory);
const publicPath = build.publicPath || '/';

const app = express();
app.disable('x-powered-by');

const proxy = httpProxy.createProxyServer({
  target: goOrigin,
  changeOrigin: false,
  xfwd: true,
  proxyTimeout: 180_000,
});

proxy.on('error', (error, _request, response) => {
  if (response.headersSent) {
    response.destroy(error);
    return;
  }
  response.status(502).json({ error: 'The library API is temporarily unavailable.' });
});

app.use(['/api', '/.well-known', '/health'], (request, response) => {
  request.url = request.originalUrl || request.url;
  proxy.web(request, response);
});

app.use(compression());
app.use(
  path.posix.join(publicPath, 'assets'),
  express.static(path.join(assetsDirectory, 'assets'), {
    immutable: true,
    maxAge: '1y',
  }),
);
app.use(publicPath, express.static(assetsDirectory, { maxAge: '1h' }));
app.all(
  '/{*splat}',
  createRequestHandler({
    build,
    mode: process.env.NODE_ENV,
  }),
);

const server = app.listen(port, host, () => {
  console.log(`Otero React Router listening on http://${host}:${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    server.close((error) => {
      if (error) console.error(error);
    });
  });
}
