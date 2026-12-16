import {
  DataGrid,
  DataPanel,
  Progress,
  EmptyState,
  ErrorState,
  ChartReadout,
} from '@/components/glass/data';
import { InlineAction } from '@/components/glass/toolbar';
import { QueryField } from '@/components/glass/actions';
import { Link } from '@/lib/router';
import { ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { UNFILED } from '@/lib/items';
import { CATEGORICAL_COLORS } from '@/lib/chartColors';
import { BasketCoveragePanel } from './BasketCoveragePanel';
import { MissingPdfDoisModal } from './MissingPdfDoisModal';
import { PageHeader } from '@/components/PageHeader';
import { useScope } from '../scope-provider';
import { useStats, StatsRefresh } from './stats';

function MissingPdfCount({ name, itemCount, withPdf, onShow }) {
  const { t, i18n } = useTranslation('dashboard');
  if (withPdf == null || name === UNFILED) return '—';
  const count = itemCount - withPdf;
  if (count <= 0) return <span className="muted">0</span>;
  return (
    <InlineAction
      className="inline-link missing-pdf-count"
      aria-haspopup="dialog"
      aria-label={t('missingPdf.view', { journal: name, count })}
      title={t('missingPdf.title')}
      onClick={() => onShow(name)}
    >
      {count.toLocaleString(i18n.language)}
      <ChevronRight size={14} aria-hidden />
    </InlineAction>
  );
}

function JournalComparison({ journals, onShowMissing }) {
  const { t, i18n } = useTranslation(['dashboard', 'common']);
  const { journals: catalog } = useScope();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [sort, setSort] = useState('count');
  const abbreviations = useMemo(
    () => new Map(catalog.map((j) => [j.name, j.abbr || j.name])),
    [catalog],
  );
  const ranked = useMemo(
    () => [...journals].sort((a, b) => b.itemCount - a.itemCount || a.name.localeCompare(b.name)),
    [journals],
  );
  const choices = useMemo(
    () => ranked.filter((j) => j.name !== UNFILED && j.years.length),
    [ranked],
  );
  const visible = useMemo(
    () => (selected ? choices.filter((j) => selected.includes(j.name)) : choices.slice(0, 5)),
    [choices, selected],
  );
  const trend = useMemo(() => {
    const byYear = new Map();
    visible.forEach((journal, index) => {
      for (const { year, count } of journal.years) {
        if (!byYear.has(year)) byYear.set(year, { year });
        byYear.get(year)[`series${index}`] = count;
      }
    });
    return [...byYear.values()].sort((a, b) => a.year - b.year);
  }, [visible]);
  const names = visible.map((row) => row.name);
  const needle = query.trim().toLowerCase();
  const rows = ranked.filter(({ name }) =>
    `${name} ${abbreviations.get(name) || ''}`.toLowerCase().includes(needle),
  );
  if (sort === 'name') rows.sort((a, b) => a.name.localeCompare(b.name));
  function toggle(name) {
    setSelected(names.includes(name) ? names.filter((n) => n !== name) : [...names, name]);
  }
  return (
    <>
      <DataPanel>
        <header className="group-heading">
          <h2 className="group-title">{t('journals.trendTitle')}</h2>
          <InlineAction onClick={() => setSelected(null)}>{t('common:reset')}</InlineAction>
        </header>
        <div className="group-content">
          <div className="trend-legend">
            {names.map((name, i) => (
              <InlineAction
                key={name}
                title={name}
                onClick={() => toggle(name)}
                aria-label={`${t('common:clear')} ${name}`}
              >
                <i style={{ background: CATEGORICAL_COLORS[i % CATEGORICAL_COLORS.length] }} />
                {abbreviations.get(name) || name} ×
              </InlineAction>
            ))}
          </div>
          {trend.length ? (
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={trend} margin={{ left: 0, right: 14, top: 12, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis
                  dataKey="year"
                  tick={{ fontSize: 11, fill: 'var(--subtle)' }}
                  interval="preserveStartEnd"
                  minTickGap={16}
                />
                <YAxis
                  width={42}
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: 'var(--subtle)' }}
                />
                <Tooltip
                  content={
                    <ChartReadout sort yearLabel={(year) => t('journals.yearLabel', { year })} />
                  }
                />
                {names.map((name, i) => (
                  <Line
                    key={name}
                    dataKey={(row) => row[`series${i}`] ?? 0}
                    name={abbreviations.get(name) || name}
                    stroke={CATEGORICAL_COLORS[i % CATEGORICAL_COLORS.length]}
                    strokeDasharray={i >= CATEGORICAL_COLORS.length ? '5 3' : undefined}
                    isAnimationActive={false}
                    dot={trend.length === 1}
                    strokeWidth={2}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <EmptyState title={t('journals.noYearData')} />
          )}
        </div>
      </DataPanel>
      <DataPanel>
        <header className="group-heading">
          <h2 className="group-title">{t('journals.countTitle')}</h2>
          <QueryField
            type="search"
            placeholder={t('journals.search')}
            aria-label={t('journals.search')}
            value={query}
            onValueChange={setQuery}
          />
        </header>
        <div className="journal-index">
          <DataGrid>
            <thead className="table-head--sticky">
              <tr>
                <th>{t('journals.compare')}</th>
                {['name', 'count'].map((field) => (
                  <th
                    key={field}
                    aria-sort={
                      sort === field ? (field === 'count' ? 'descending' : 'ascending') : 'none'
                    }
                  >
                    <InlineAction onClick={() => setSort(field)}>
                      {t(field === 'name' ? 'journals.colJournal' : 'journals.colCount')}{' '}
                      {sort === field ? (field === 'count' ? '↓' : '↑') : ''}
                    </InlineAction>
                  </th>
                ))}
                <th>{t('missingPdf.column')}</th>
                <th>{t('overview.withPdf')}</th>
                <th>{t('overview.parsed')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ name, itemCount, years, withPdf, withFullText }) => (
                <tr key={name}>
                  <td>
                    {name !== UNFILED && years.length > 0 && (
                      <InlineAction
                        className="compare-toggle"
                        aria-label={`${t('journals.compare')} ${name}`}
                        aria-pressed={names.includes(name)}
                        onClick={() => toggle(name)}
                      >
                        {names.includes(name) ? '✓' : '+'}
                      </InlineAction>
                    )}
                  </td>
                  <td>
                    <Link
                      prefetch={false}
                      to={`/library?journal=${encodeURIComponent(name)}`}
                      title={name}
                    >
                      {name === UNFILED ? (
                        t('common:unfiled')
                      ) : (
                        <>
                          <span className="hidden sm:inline">{name}</span>
                          <span className="sm:hidden">{abbreviations.get(name) || name}</span>
                        </>
                      )}
                    </Link>
                  </td>
                  <td>{itemCount.toLocaleString(i18n.language)}</td>
                  <td>
                    <MissingPdfCount
                      name={name}
                      itemCount={itemCount}
                      withPdf={withPdf}
                      onShow={onShowMissing}
                    />
                  </td>
                  {[
                    [withPdf, 'hasPdf'],
                    [withFullText, 'hasFullText'],
                  ].map(([count, field]) => (
                    <td key={field}>
                      {count == null ? (
                        '—'
                      ) : (
                        <Link
                          prefetch={false}
                          to={`/library?journal=${encodeURIComponent(name)}&${field}=1`}
                        >
                          {count.toLocaleString(i18n.language)}
                          {itemCount > 0 && ` (${((count * 100) / itemCount).toFixed(1)}%)`}
                        </Link>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </DataGrid>
          {!rows.length && <EmptyState title={t('noData')} />}
        </div>
      </DataPanel>
    </>
  );
}
export function DashboardJournals() {
  const { t } = useTranslation('dashboard');
  const [missingJournal, setMissingJournal] = useState(null);
  const stats = useStats('/api/stats/journals');
  const coverage = useStats('/api/stats/doi-coverage/breakdown');
  return (
    <div className="page page-stack">
      <PageHeader
        title={t('nav.journals')}
        actions={<StatsRefresh queries={[stats, coverage]} />}
      />
      {stats.loading && <Progress />}
      {stats.error && <ErrorState message={stats.error.message} onRetry={stats.refresh} />}
      {stats.data && (
        <JournalComparison journals={stats.data.journals} onShowMissing={setMissingJournal} />
      )}
      {missingJournal && (
        <MissingPdfDoisModal
          journal={missingJournal}
          onClose={() => setMissingJournal(null)}
          onRefresh={stats.refresh}
        />
      )}
      {coverage.loading && <Progress />}
      {coverage.error && <ErrorState message={coverage.error.message} onRetry={coverage.refresh} />}
      {coverage.data && coverage.data.configured !== false && (
        <BasketCoveragePanel data={coverage.data} />
      )}
    </div>
  );
}
