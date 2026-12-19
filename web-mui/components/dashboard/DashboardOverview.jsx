import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FileText,
  Users,
  BookMarked,
  Link2,
  Paperclip,
  Hash,
  BookOpen,
  ChevronRight,
} from 'lucide-react';
import { Link, useNavigate } from '@/lib/router';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/api/client';
import { CoverageBar, DataGrid, Metric, Progress, EmptyState } from '../glass/data';
import { GlassTabs } from '../liquid-glass/glass-tabs';
import { useOverview, useStats, useTimeline } from './stats';
import { AnalysisHeader, Disclosure, QueryStatus, percent, useAnalysisParams } from './workspace';
import { YearChart } from './YearChart';

const DoiCoverageVenn = lazy(() =>
  import('./DoiCoverageVenn').then((m) => ({ default: m.DoiCoverageVenn })),
);

function Distribution({ rows }) {
  const { t, i18n } = useTranslation('dashboard');
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  if (!rows.length) return <EmptyState title={t('noData')} />;
  return (
    <dl className="distribution">
      {rows.map(({ label, count }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            <CoverageBar value={(100 * count) / Math.max(total, 1)} />
            <span>{count.toLocaleString(i18n.language)}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function OverviewTrend({ timeline }) {
  const { t, i18n } = useTranslation('dashboard');
  const [params, select] = useAnalysisParams();
  const navigate = useNavigate();
  const all = params.get('range') === 'all';
  const current = new Date().getFullYear();
  const points = timeline.data?.years || [];
  const recent = points.filter(({ year }) => year >= current - 9 && year <= current);
  const byYear = new Map(recent.map(({ year, count }) => [year, count]));
  let years = all ? points : recent;
  if (!all && recent.length) {
    years = Array.from({ length: 10 }, (_, index) => {
      const year = current - 9 + index;
      return { year, count: byYear.get(year) ?? 0 };
    });
  }
  function target(year) {
    const query = new URLSearchParams({ year });
    if (!all) {
      query.set('yearFrom', current - 9);
      query.set('yearTo', current);
    }
    return `/dashboard/timeline?${query}`;
  }
  return (
    <section className="analysis-section">
      <header className="analysis-heading">
        <h2>{t('overview.trend')}</h2>
        <GlassTabs
          size="sm"
          aria-label={t('timeline.yearSpan')}
          value={all ? 'all' : '10y'}
          options={[
            { value: '10y', label: t('overview.decade') },
            { value: 'all', label: t('timeline.all') },
          ]}
          onValueChange={(range) => select({ range })}
        />
      </header>
      <QueryStatus query={timeline} />
      {timeline.data && (
        <>
          <YearChart years={years} onSelect={(year) => navigate(target(year))} />
          <div className="analysis-caption">
            <span>{byYear.has(current) && t('overview.partial', { year: current })}</span>
            <Link to="/dashboard/timeline">
              {t('overview.openTimeline')} <ChevronRight size={15} />
            </Link>
          </div>
          <ul className="sr-only focus-within:not-sr-only">
            {(all ? points : recent).map(({ year, count }) => (
              <li key={year}>
                <Link to={target(year)}>
                  {year} · {count.toLocaleString(i18n.language)}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

const combinations = [
  ['both', 'pdfOnly'],
  ['fullTextOnly', 'neither'],
];

function Resources({ overview }) {
  const { t, i18n } = useTranslation(['dashboard', 'item']);
  const locale = i18n.language;
  const fulltext = overview.fulltext || {};
  const done = fulltext.done || 0;
  const rate = percent(done, done + (fulltext.failed || 0), locale);
  return (
    <section className="analysis-section">
      <h2>{t('overview.coverage')}</h2>
      <div className="resource-summary">
        {[
          [Paperclip, 'withPdf', overview.withPdf, '/library?hasPdf=1'],
          [BookOpen, 'parsed', overview.withMarkdown, '/library?hasFullText=1'],
          [Link2, 'withDoi', overview.withDoi],
        ].map(([Icon, label, value, to]) => {
          const text = (
            <>
              <Icon size={16} />
              {t(`overview.${label}`)}
            </>
          );
          return (
            <div key={label}>
              {to ? <Link to={to}>{text}</Link> : <span>{text}</span>}
              <strong>{value?.toLocaleString(locale) ?? '—'}</strong>
              <span>{percent(value, overview.totalItems, locale)}</span>
              <CoverageBar value={(100 * (value ?? 0)) / Math.max(overview.totalItems, 1)} />
            </div>
          );
        })}
      </div>
      <Disclosure title={t('overview.resources')}>
        <DataGrid className="resource-grid" aria-label={t('overview.resources')}>
          <thead>
            <tr>
              <td />
              <th scope="col">{t('overview.parsed')}</th>
              <th scope="col">{t('overview.unparsed')}</th>
            </tr>
          </thead>
          <tbody>
            {combinations.map((row, i) => (
              <tr key={row[0]}>
                <th scope="row">{t(i ? 'overview.noPdf' : 'overview.withPdf')}</th>
                {row.map((key, j) => (
                  <td key={key}>
                    <Link to={`/library?hasPdf=${1 - i}&hasFullText=${1 - j}`}>
                      <span className="sr-only">{t(`overview.${key}`)}</span>
                      {overview.resourceCounts?.[key]?.toLocaleString(locale) ?? '—'}
                    </Link>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </DataGrid>
      </Disclosure>
      <Disclosure title={t('overview.typeDistTitle')}>
        <Distribution
          rows={(overview.itemTypes || []).map((row) => ({
            ...row,
            label: t(`item:type.${row.itemType}`, { defaultValue: row.itemType }),
          }))}
        />
      </Disclosure>
      <Disclosure title={t('overview.fulltextTitle')} summary={t('overview.rate', { rate })}>
        <p className="muted">{t('overview.successRate', { rate })}</p>
        <Distribution
          rows={Object.entries(fulltext).map(([state, count]) => ({
            count,
            label: t(`fulltextState.${state}`, { defaultValue: state }),
          }))}
        />
      </Disclosure>
    </section>
  );
}

export function DashboardOverview({ initialSummary }) {
  const { t, i18n } = useTranslation('dashboard');
  const summary = useOverview(initialSummary);
  const timeline = useTimeline();
  const coverage = useStats('/api/stats/doi-coverage');
  const root = useAsync((signal) => api.getMerkleRoot({ signal }), []);
  const overview = summary.data;
  return (
    <div className="analysis analysis-overview">
      <AnalysisHeader title={t('nav.overview')} queries={[summary, timeline, coverage, root]} />
      <QueryStatus query={summary} />
      {overview && (
        <div className="analysis-metrics overview-metrics">
          {[
            [FileText, 'totalItems', overview.totalItems, '/library'],
            [BookMarked, 'journalCount', overview.journalCount, '/dashboard/journals'],
            [Users, 'authors', overview.totalAuthors, '/dashboard/authors/stats'],
          ].map(([Icon, label, value, to]) => (
            <Link key={label} to={to}>
              <Metric
                icon={<Icon />}
                label={
                  <>
                    {t(`overview.${label}`)}
                    <ChevronRight size={14} />
                  </>
                }
                value={value?.toLocaleString(i18n.language) ?? '—'}
              />
            </Link>
          ))}
        </div>
      )}
      <OverviewTrend timeline={timeline} />
      {overview && <Resources overview={overview} />}
      <QueryStatus query={coverage} />
      {coverage.data && coverage.data.configured !== false && (
        <section className="analysis-section">
          <h2>{t('overview.coverageTitle')}</h2>
          <Suspense fallback={<Progress />}>
            <DoiCoverageVenn data={coverage.data} />
          </Suspense>
        </section>
      )}
      <QueryStatus query={root} />
      {root.data?.root && (
        <Link className="hash-link" to="/dashboard/merkle">
          <Hash size={16} />
          {t('nav.merkle')}
          <code>{root.data.root}</code>
          <span>{t('overview.merkleLeaves', { count: root.data.leafCount })}</span>
          <ChevronRight size={16} />
        </Link>
      )}
    </div>
  );
}
