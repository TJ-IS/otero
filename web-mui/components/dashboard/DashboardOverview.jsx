import { lazy, Suspense } from 'react';
import {
  CoverageBar,
  DataPanel,
  Metric,
  Progress,
  EmptyState,
  ErrorState,
} from '@/components/glass/data';
import { useStats, StatsRefresh } from './stats';
import { useTranslation } from 'react-i18next';
import { Link } from '@/lib/router';
import { FileText, Users, BookMarked, Link2, Paperclip, Hash, BookOpen } from 'lucide-react';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/api/client';

import { PageHeader } from '@/components/PageHeader';

const DoiCoverageVenn = lazy(() =>
  import('./DoiCoverageVenn').then((m) => ({ default: m.DoiCoverageVenn })),
);

function Distribution({ rows }) {
  const { i18n } = useTranslation();
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  return (
    <dl className="distribution">
      {rows.map((row) => (
        <div key={row.itemType || row.state}>
          <dt>{row.label}</dt>
          <dd>
            <CoverageBar value={(row.count * 100) / Math.max(total, 1)} />
            <span>{row.count.toLocaleString(i18n.language)}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

const resourceFilters = {
  both: 'hasPdf=1&hasFullText=1',
  pdfOnly: 'hasPdf=1&hasFullText=0',
  fullTextOnly: 'hasPdf=0&hasFullText=1',
  neither: 'hasPdf=0&hasFullText=0',
};

function percent(n, total, locale) {
  return total
    ? `${((100 * n) / total).toLocaleString(locale, { maximumFractionDigits: 1 })}%`
    : '—';
}

export function DashboardOverview({ initialSummary }) {
  const { t, i18n } = useTranslation(['dashboard', 'common', 'item']);
  const summary = useStats('/api/stats/overview', initialSummary);
  const coverage = useStats('/api/stats/doi-coverage');
  const root = useAsync((signal) => api.getMerkleRoot({ signal }), []);
  const overview = summary.data;
  const fulltext = overview?.fulltext || {};
  const fulltextData = Object.entries(fulltext).map(([state, count]) => ({
    state,
    count,
    label: t(`fulltextState.${state}`, { defaultValue: state }),
  }));
  const itemTypes = (overview?.itemTypes || []).map((row) => ({
    ...row,
    label: t(`item:type.${row.itemType}`, { defaultValue: row.itemType }),
  }));
  const done = fulltext.done || 0;
  return (
    <div className="page page-stack">
      <PageHeader
        title={t('nav.overview')}
        actions={<StatsRefresh queries={[summary, coverage]} />}
      />
      {summary.loading && <Progress />}
      {summary.error && <ErrorState message={summary.error.message} onRetry={summary.refresh} />}
      {overview && (
        <>
          <div className="stat-grid overview-stats">
            {[
              [FileText, 'totalItems', overview.totalItems, '/library'],
              [BookMarked, 'journalCount', overview.journalCount, '/dashboard/journals'],
              [Users, 'authors', overview.totalAuthors, '/dashboard/authors/stats'],
              [Link2, 'withDoi', overview.withDoi, null],
              [Paperclip, 'withPdf', overview.withPdf, '/library?hasPdf=1'],
              [BookOpen, 'parsed', overview.withMarkdown, '/library?hasFullText=1'],
            ].map(([Icon, label, value, to], i) => {
              const metric = (
                <Metric
                  key={label}
                  icon={<Icon size={16} />}
                  label={t(`overview.${label}`)}
                  value={value}
                  sub={i >= 3 ? percent(value, overview.totalItems, i18n.language) : null}
                />
              );
              return to ? (
                <Link key={label} prefetch={false} to={to}>
                  {metric}
                </Link>
              ) : (
                metric
              );
            })}
          </div>
          <DataPanel>
            <header className="group-heading">
              <h2 className="group-title">{t('overview.resources')}</h2>
            </header>
            <div className="resource-grid">
              {Object.entries(resourceFilters).map(([key, query]) => {
                const count = overview.resourceCounts?.[key];
                return (
                  <Link key={key} to={`/library?${query}`} prefetch={false}>
                    <span>{t(`overview.${key}`)}</span>
                    <strong>{count?.toLocaleString(i18n.language) ?? '—'}</strong>
                    <CoverageBar value={(100 * (count || 0)) / Math.max(1, overview.totalItems)} />
                  </Link>
                );
              })}
            </div>
          </DataPanel>
          <div className="grid gap-4 lg:grid-cols-2">
            {[
              [t('overview.typeDistTitle'), itemTypes, t('overview.typeDistDesc')],
              [
                t('overview.fulltextTitle'),
                fulltextData,
                t('overview.successRate', {
                  rate: percent(done, done + (fulltext.failed || 0), i18n.language),
                }),
              ],
            ].map(([title, rows, description]) => (
              <DataPanel key={title}>
                <header className="group-heading">
                  <h2 className="group-title">{title}</h2>
                  <div className="group-summary">{description}</div>
                </header>
                <div className="group-content">
                  {rows.length ? <Distribution rows={rows} /> : <EmptyState title={t('noData')} />}
                </div>
              </DataPanel>
            ))}
          </div>
        </>
      )}
      {coverage.loading && <Progress />}
      {coverage.error && <ErrorState message={coverage.error.message} onRetry={coverage.refresh} />}
      {coverage.data && coverage.data.configured !== false && (
        <DataPanel>
          <header className="group-heading">
            <h2 className="group-title">{t('overview.coverageTitle')}</h2>
            <div className="group-summary">{t('overview.coverageDesc')}</div>
          </header>
          <div className="group-content">
            <Suspense fallback={<Progress />}>
              <DoiCoverageVenn data={coverage.data} />
            </Suspense>
          </div>
        </DataPanel>
      )}
      {root.error && <ErrorState message={root.error.message} onRetry={root.refresh} />}
      {root.data?.root && (
        <Link className="hash-link" prefetch={false} to="/dashboard/merkle">
          <Hash size={16} />
          {t('nav.merkle')}
          <code>{root.data.root}</code>
          <span>{t('overview.merkleLeaves', { count: root.data.leafCount })}</span>
        </Link>
      )}
    </div>
  );
}
