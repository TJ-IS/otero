import Link from 'next/link';
import { PageHeading } from '../../../components/catalog';

export const metadata = { title: 'Open API' };
const endpoints = [
  ['/journals', 'Exact journal names and item counts'],
  ['/articles', 'Search and filter articles'],
  ['/search', 'Search articles and authors in one request'],
  ['/authors', 'Find authors by name'],
  ['/authors/{id}/items', 'Public articles by an author'],
  ['/items/{key}', 'Article metadata'],
  ['/items/by-doi?doi=…', 'Look up article metadata by DOI'],
  ['/items/{key}/markdown', 'Extracted full text'],
  ['/items/{key}/pdf-url', 'A short-lived link to the PDF'],
  ['/items/{key}/structure', 'Outline, figures, tables and references'],
  ['/items/{key}/export?format=ris', 'Export one citation as BibTeX or RIS'],
  ['/articles/export?format=bibtex', 'Export citations for matching articles'],
  ['/facets', 'Counts by year, journal, type and resource availability'],
  ['/stats/overview', 'Collection totals'],
  ['/stats/timeline', 'Publication counts by year'],
];

export default function ApiDocs() {
  return (
    <>
      <PageHeading title="Open API" description="Read-only access to the Otero research library." />
      <p>
        Send GET requests to <code>/api/open/v1</code>. Exact journal names come from{' '}
        <a href="/api/open/v1/journals">the journals endpoint</a>.
      </p>
      <p>
        Article filters include <code>journal</code>, <code>journals</code>, <code>year</code>,{' '}
        <code>yearFrom</code>, <code>yearTo</code> and <code>type</code>. Pagination starts at 1 and
        defaults to 20 items per page, with a maximum of 100.
      </p>
      <dl className="endpoint-list">
        {endpoints.map(([route, purpose]) => (
          <div key={route}>
            <dt>
              <code>{route}</code>
            </dt>
            <dd>{purpose}</dd>
          </div>
        ))}
      </dl>
      <Link className="text-link" href="/docs/agents">
        Agent discovery and skill documentation
      </Link>
    </>
  );
}
