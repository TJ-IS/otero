import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import {
  ArticleList,
  PageHeading,
  PageLinks,
  ResourceError,
  formatNumber,
} from '../../components/catalog';
import { LibraryFilters } from '../../components/library-filters';
import { workbenchEnabled, workbenchURL } from '../../lib/workbench';
import { getOpen, readFilters } from '../../lib/api';

export const metadata = { title: 'Library' };

export default async function Library({ searchParams }) {
  const filters = readFilters(await searchParams);
  let data, error;
  try {
    data = await getOpen('/articles', filters);
  } catch (cause) {
    error = cause;
  }
  return (
    <>
      <PageHeading
        title="Library"
        description="Browse the AIS Basket by journal or publication year."
      />
      {workbenchEnabled() && (
        <div className="workbench-actions">
          <Button variant="outlined" href={workbenchURL('/library')}>
            Open library workbench
          </Button>
        </div>
      )}
      <div className="library-layout" key={JSON.stringify(filters)}>
        <aside className="filter-panel">
          <Typography variant="h3" component="h2">
            Filters
          </Typography>
          <LibraryFilters filters={filters} />
        </aside>
        <section aria-label="Articles">
          {error ? (
            <ResourceError error={error} />
          ) : (
            <>
              <header className="section-header">
                <Typography variant="h2" component="h2">
                  {formatNumber(data.total)} {data.total === 1 ? 'article' : 'articles'}
                </Typography>
              </header>
              <ArticleList items={data.items} />
              <PageLinks
                path="/library"
                page={data.page}
                totalPages={data.totalPages}
                filters={filters}
              />
            </>
          )}
        </section>
      </div>
    </>
  );
}
