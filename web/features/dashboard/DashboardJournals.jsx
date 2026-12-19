import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, X, RotateCcw } from 'lucide-react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { DataGrid, EmptyState, ChartReadout } from '@/components/glass/data';
import { InlineAction } from '@/components/glass/toolbar';
import { Action, QueryField, Tick } from '@/components/glass/actions';
import { GlassTabs } from '@/components/liquid-glass/glass-tabs';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { Link } from '@/lib/router';
import { UNFILED } from '@/lib/items';
import { CATEGORICAL_COLORS } from '@/lib/chartColors';
import { BasketCoveragePanel } from './BasketCoveragePanel';
import { MissingPdfDoisModal } from './MissingPdfDoisModal';
import { useScope } from '@/components/scope-provider';
import { useStats } from './stats';
import {
  AnalysisBrowser,
  AnalysisHeader,
  AnalysisList,
  AnalysisRow,
  Disclosure,
  FilterMenu,
  QueryStatus,
  percent,
  useAnalysisParams,
  useValidSelection,
} from './workspace';

function MissingPdfCount({ row, onShow }) {
  const { t, i18n } = useTranslation('dashboard');
  if (row.withPdf == null || row.name === UNFILED) return '—';
  const count = row.itemCount - row.withPdf;
  if (count <= 0) return '0';
  return (
    <InlineAction
      className="inline-link missing-pdf-count"
      aria-haspopup="dialog"
      aria-label={t('missingPdf.view', { journal: row.name, count })}
      onClick={() => onShow(row.name)}
    >
      {count.toLocaleString(i18n.language)}
      <ChevronRight size={14} aria-hidden />
    </InlineAction>
  );
}

function JournalTable({ rows, onShow }) {
  const { t, i18n } = useTranslation('dashboard');
  const format = (value) => value.toLocaleString(i18n.language);
  return (
    <DataGrid className="journal-metrics" aria-label={t('journals.countTitle')}>
      <thead className="table-head--sticky">
        <tr>
          {[
            'journals.colJournal',
            'journals.colCount',
            'overview.withPdf',
            'overview.withText',
            'missingPdf.column',
          ].map((key) => (
            <th scope="col" key={key}>
              {t(key)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const href = `/library?journal=${encodeURIComponent(row.name)}`;
          return (
            <tr key={row.name}>
              <th scope="row">
                <Link to={href} title={row.label}>
                  {row.short}
                </Link>
              </th>
              <td>
                <Link to={href}>{format(row.itemCount)}</Link>
              </td>
              {[
                [row.withPdf, 'hasPdf'],
                [row.withFullText, 'hasFullText'],
              ].map(([count, key]) => (
                <td key={key}>
                  {count == null ? (
                    '—'
                  ) : (
                    <Link to={`${href}&${key}=1`}>
                      {format(count)}
                      <small>{percent(count, row.itemCount, i18n.language)}</small>
                    </Link>
                  )}
                </td>
              ))}
              <td>
                <MissingPdfCount row={row} onShow={onShow} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </DataGrid>
  );
}

function JournalTrend({ rows, onShow }) {
  const { t, i18n } = useTranslation('dashboard');
  const points = useMemo(() => {
    const years = new Map();
    for (const row of rows) {
      for (const { year, count } of row.years) {
        if (!years.has(year)) years.set(year, { year });
        years.get(year)[row.series] = count;
      }
    }
    return [...years.values()].sort((a, b) => a.year - b.year);
  }, [rows]);
  if (!points.length)
    return (
      <>
        <EmptyState title={t('journals.noYearData')} />
        <JournalTable rows={rows} onShow={onShow} />
      </>
    );
  const tick = { fontSize: 12, fill: 'var(--subtle)' };
  const current = new Date().getFullYear();
  return (
    <>
      <div className="year-chart">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <LineChart data={points} margin={{ left: 0, right: 14, top: 12, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis
              dataKey="year"
              tick={tick}
              tickLine={false}
              axisLine={false}
              interval="preserveStartEnd"
              minTickGap={16}
            />
            <YAxis width={42} allowDecimals={false} tick={tick} tickLine={false} axisLine={false} />
            <Tooltip
              content={
                <ChartReadout
                  sort
                  yearLabel={(year) => t('journals.yearLabel', { year })}
                  formatter={(n) => n.toLocaleString(i18n.language)}
                />
              }
            />
            {rows.map((row) => (
              <Line
                key={row.name}
                dataKey={(point) => point[row.series] ?? 0}
                name={row.short}
                stroke={row.color}
                strokeDasharray={row.dash}
                isAnimationActive={false}
                dot={points.length === 1}
                strokeWidth={2}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {points.some((row) => row.year === current) && (
        <p className="analysis-caption mb-3">{t('overview.partial', { year: current })}</p>
      )}
      <JournalTable rows={rows} onShow={onShow} />
      <Disclosure title={t('journals.yearlyCounts')}>
        <DataGrid className="journal-metrics annual-counts" aria-label={t('journals.yearlyCounts')}>
          <thead className="table-head--sticky">
            <tr>
              <th scope="col">{t('timeline.colYear')}</th>
              {rows.map((row) => (
                <th scope="col" key={row.name} title={row.label}>
                  {row.short}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.year}>
                <th scope="row">{point.year}</th>
                {rows.map((row) => (
                  <td key={row.name}>{(point[row.series] ?? 0).toLocaleString(i18n.language)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </DataGrid>
      </Disclosure>
    </>
  );
}

function JournalCoverage({ query }) {
  return (
    <>
      <QueryStatus query={query} />
      {query.data && query.data.configured !== false && <BasketCoveragePanel data={query.data} />}
    </>
  );
}

function JournalBrowser({ journals, coverage, onShow }) {
  const { t, i18n } = useTranslation(['dashboard', 'common']);
  const { journals: catalog } = useScope();
  const [params, select] = useAnalysisParams();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('count');
  const ranked = useMemo(() => {
    const abbreviations = new Map(catalog.map((j) => [j.name, j.abbr]));
    return [...journals]
      .sort((a, b) => b.itemCount - a.itemCount || a.name.localeCompare(b.name))
      .map((row, index) => {
        const label = row.name === UNFILED ? t('common:unfiled') : row.name;
        const cycle = Math.floor(index / CATEGORICAL_COLORS.length);
        return {
          ...row,
          label,
          short: abbreviations.get(row.name) || label,
          series: `series${index}`,
          color: CATEGORICAL_COLORS[index % CATEGORICAL_COLORS.length],
          dash: cycle ? `${3 + cycle} 3` : undefined,
          comparable: row.name !== UNFILED && row.years.length > 0,
        };
      });
  }, [catalog, journals, t]);
  const choices = ranked.filter((row) => row.comparable);
  const requested = params.getAll('compare');
  const checked = choices.filter((row) => requested.includes(row.name));
  const empty = requested.length === 1 && requested[0] === '';
  const compared = checked.length || empty ? checked : choices.slice(0, 5);
  const names = compared.map((row) => row.name);
  const active = ranked.find((row) => row.name === params.get('journal'));
  const single = Boolean(active) && params.get('view') !== 'compare';
  const visible = single ? [active] : compared;
  useValidSelection({
    view: single ? 'single' : null,
    journal: single ? active.name : null,
    compare: checked.length || empty ? names : null,
  });
  const needle = query.trim().toLowerCase();
  const filtered = ranked.filter((row) =>
    `${row.label} ${row.short}`.toLowerCase().includes(needle),
  );
  if (sort === 'name') filtered.sort((a, b) => a.label.localeCompare(b.label));
  function toggle(name) {
    const compare = names.includes(name) ? names.filter((n) => n !== name) : [...names, name];
    select({ view: null, journal: null, compare });
  }
  function openJournal(row) {
    select({ view: 'single', journal: row.name });
  }
  const labels = { count: t('journals.colCount'), name: t('journals.colJournal') };
  return (
    <AnalysisBrowser
      label={t('journals.choose')}
      title={t('nav.journals')}
      selection={active?.name}
      renderList={(close) => (
        <AnalysisList
          footer={
            <Action className="picker-done" onClick={close} size="sm">
              {t('journals.done')}
            </Action>
          }
          controls={
            <>
              <div className="library-controls">
                <QueryField
                  type="search"
                  placeholder={t('journals.search')}
                  aria-label={t('journals.search')}
                  value={query}
                  onValueChange={setQuery}
                />
                <FilterMenu>
                  {(dismiss) => (
                    <GlassSelect
                      label={t('journals.sort')}
                      value={sort}
                      options={Object.entries(labels).map(([value, label]) => ({ value, label }))}
                      onValueChange={(value) => {
                        setSort(value);
                        dismiss();
                      }}
                    />
                  )}
                </FilterMenu>
              </div>
              <div className="analysis-caption">
                <span>{t('journals.comparing', { count: names.length })}</span>
                <InlineAction onClick={() => select({ view: null, journal: null, compare: null })}>
                  <RotateCcw size={13} />
                  {t('common:reset')}
                </InlineAction>
              </div>
            </>
          }
        >
          {filtered.map((row) => (
            <AnalysisRow
              key={row.name}
              id={row.name}
              title={row.label}
              selected={single && active.name === row.name}
              detail={
                <div className="record-source">
                  <span>
                    {row.short !== row.label && `${row.short} · `}
                    {t('journals.items', { count: row.itemCount.toLocaleString(i18n.language) })}
                  </span>
                  <span>PDF {percent(row.withPdf, row.itemCount, i18n.language)}</span>
                </div>
              }
              onSelect={() => {
                openJournal(row);
                close();
              }}
            >
              <Tick
                label={`${t('journals.compare')} ${row.label}`}
                checked={names.includes(row.name)}
                disabled={!row.comparable}
                onChange={() => toggle(row.name)}
              />
            </AnalysisRow>
          ))}
          {!filtered.length && <EmptyState title={t('noData')} />}
        </AnalysisList>
      )}
    >
      <header className="analysis-heading journal-heading">
        <h2>{single ? active.label : t('journals.trendTitle')}</h2>
        <GlassTabs
          size="sm"
          aria-label={t('nav.journals')}
          value={single ? 'single' : 'compare'}
          options={[
            { value: 'compare', label: t('journals.compare') },
            { value: 'single', label: t('journals.single') },
          ]}
          onValueChange={(view) =>
            view === 'single'
              ? openJournal(compared[0] || ranked[0])
              : select({ view: null, journal: null })
          }
        />
      </header>
      {single ? (
        <Link className="analysis-link" to={`/library?journal=${encodeURIComponent(active.name)}`}>
          {t('browse')}
          <ChevronRight size={15} />
        </Link>
      ) : (
        <div className="active-filters trend-series">
          {compared.map((row) => (
            <Action
              key={row.name}
              size="sm"
              title={row.label}
              aria-label={`${t('common:clear')} ${row.label}`}
              onClick={() => toggle(row.name)}
            >
              <i style={{ background: row.color }} />
              {row.short}
              <X size={13} />
            </Action>
          ))}
        </div>
      )}
      <div className="journal-index">
        {visible.length ? (
          <JournalTrend rows={visible} onShow={onShow} />
        ) : !choices.length ? (
          <EmptyState title={t('journals.noYearData')} />
        ) : (
          <EmptyState
            title={t('journals.noSelection')}
            action={
              <Action size="sm" onClick={() => select({ compare: null })}>
                {t('common:reset')}
              </Action>
            }
          />
        )}
      </div>
      <section className="analysis-section">
        <Disclosure title={t('journals.countTitle')} summary={filtered.length}>
          <JournalTable rows={filtered} onShow={onShow} />
        </Disclosure>
      </section>
      <JournalCoverage query={coverage} />
    </AnalysisBrowser>
  );
}

export function DashboardJournals() {
  const { t } = useTranslation('dashboard');
  const [missingJournal, setMissingJournal] = useState(null);
  const stats = useStats('/api/stats/journals');
  const coverage = useStats('/api/stats/doi-coverage/breakdown');
  return (
    <>
      <AnalysisHeader title={t('nav.journals')} queries={[stats, coverage]} />
      <QueryStatus query={stats} />
      {stats.data?.journals.length ? (
        <JournalBrowser
          journals={stats.data.journals}
          coverage={coverage}
          onShow={setMissingJournal}
        />
      ) : (
        !stats.loading && (
          <div className="analysis">
            {stats.data && <EmptyState title={t('noData')} />}
            <JournalCoverage query={coverage} />
          </div>
        )
      )}
      {missingJournal && (
        <MissingPdfDoisModal
          journal={missingJournal}
          onClose={() => setMissingJournal(null)}
          onRefresh={stats.refresh}
        />
      )}
    </>
  );
}
