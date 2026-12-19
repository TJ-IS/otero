import { index, route } from '@react-router/dev/routes';

export default [
  index('routes/root-index.js'),
  route('robots.txt', 'routes/robots.js'),
  route('sitemap.xml', 'routes/sitemap.js'),
  route('llms.txt', 'routes/llms.js'),
  route(':locale', 'routes/locale-layout.jsx', [
    index('routes/locale-index.js'),
    route('library', 'routes/library.jsx'),
    route('search', 'routes/search.jsx'),
    route('journals', 'routes/journals.jsx'),
    route('items/:key', 'routes/item.jsx'),
    route('authors/:id', 'routes/author.jsx'),
    route('docs', 'routes/docs-index.js'),
    route('docs/api', 'routes/docs-api.jsx'),
    route('docs/agents', 'routes/docs-agents.jsx'),
    route('dashboard/*', 'routes/dashboard.jsx'),
    route('admin/*', 'routes/admin.jsx'),
    route('*', 'routes/not-found.jsx'),
  ]),
];
