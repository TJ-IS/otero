import Link from 'next/link';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { PageHeading, ResourceError, formatNumber } from '../../components/catalog';
import { workbenchEnabled, workbenchURL } from '../../lib/workbench';
import { getOpen, queryString } from '../../lib/api';

export const metadata = { title: 'Dashboard' };
export const dynamic = 'force-dynamic';

const analytics = [
  ['/', 'Coverage & ingestion'],
  ['/journals', 'Journal analytics'],
  ['/timeline', 'Detailed timeline'],
  ['/authors', 'Author network'],
  ['/authors/stats', 'Author statistics'],
  ['/merkle', 'Merkle verification'],
];

export default async function Dashboard() {
  const [overview, timeline] = await Promise.allSettled([
    getOpen('/stats/overview'),
    getOpen('/stats/timeline'),
  ]);
  const years = timeline.value?.years || [];
  const maximum = Math.max(1, ...years.map(({ count }) => count));
  const labels = [
    ['totalItems', 'Articles'],
    ['totalAuthors', 'Authors'],
    ['withPdf', 'With PDF'],
    ['withMarkdown', 'With Markdown'],
  ];
  return (
    <>
      <PageHeading
        title="Collection dashboard"
        description="Publication history and full-text coverage across the AIS Basket."
      />
      {workbenchEnabled() && (
        <nav className="workbench-actions" aria-label="Collection tools">
          {analytics.map(([path, label]) => (
            <Button
              variant="outlined"
              href={workbenchURL(`/dashboard${path === '/' ? '' : path}`)}
              key={path}
            >
              {label}
            </Button>
          ))}
        </nav>
      )}
      {overview.status === 'rejected' ? (
        <ResourceError error={overview.reason} />
      ) : (
        <dl className="dashboard-metrics">
          {labels.map(([key, label]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{formatNumber(overview.value[key])}</dd>
            </div>
          ))}
        </dl>
      )}
      <section className="dashboard-timeline">
        <header className="section-header">
          <Typography variant="h2" component="h2">
            Publications by year
          </Typography>
        </header>
        {timeline.status === 'rejected' ? (
          <ResourceError error={timeline.reason} />
        ) : years.length ? (
          <ul className="timeline">
            {[...years].reverse().map(({ year, count }) => (
              <li key={year}>
                <Link href={`/library${queryString({ year })}`}>
                  <strong>{year}</strong>
                  <span className="bar-track">
                    <span style={{ width: `${(count / maximum) * 100}%` }} />
                  </span>
                  <span>{formatNumber(count)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty-state">No dated publications yet.</p>
        )}
      </section>
    </>
  );
}
