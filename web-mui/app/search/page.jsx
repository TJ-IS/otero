import Link from 'next/link';
import Typography from '@mui/material/Typography';
import {
  ArticleList,
  PageHeading,
  PageLinks,
  ResourceError,
  SearchForm,
  formatNumber,
} from '../../components/catalog';
import { getOpen, readFilters } from '../../lib/api';

export const metadata = { title: 'Search', robots: { index: false, follow: true } };

export default async function Search({ searchParams }) {
  const { q, page } = readFilters(await searchParams);
  let data, error;
  if (q) {
    try {
      data = await getOpen('/search', { q, page });
    } catch (cause) {
      error = cause;
    }
  }
  return (
    <>
      <PageHeading
        title="Search"
        description="Find articles by title or DOI, search indexed full text, or look up an author."
      />
      <div className="query-bar">
        <SearchForm key={q} q={q} />
      </div>
      {error && <ResourceError error={error} />}
      {data && (
        <>
          <div className="search-results">
            <section>
              <header className="section-header">
                <Typography variant="h2" component="h2">
                  Articles <span className="count">{formatNumber(data.articles.total)}</span>
                </Typography>
              </header>
              <ArticleList items={data.articles.items} empty="No matching articles on this page." />
            </section>
            <section>
              <header className="section-header">
                <Typography variant="h2" component="h2">
                  Authors <span className="count">{formatNumber(data.authors.total)}</span>
                </Typography>
              </header>
              {data.authors.items.length ? (
                <ul className="author-results">
                  {data.authors.items.map(({ id, name, paperCount }) => (
                    <li key={id}>
                      <Link href={`/authors/${id}`}>{name}</Link>
                      <span>{formatNumber(paperCount)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-state">No matching authors on this page.</p>
              )}
            </section>
          </div>
          <PageLinks
            path="/search"
            page={page}
            totalPages={Math.max(data.articles.totalPages, data.authors.totalPages)}
            filters={{ q }}
          />
        </>
      )}
    </>
  );
}
