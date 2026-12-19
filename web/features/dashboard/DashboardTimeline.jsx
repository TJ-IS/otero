import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, X } from 'lucide-react';
import { Link } from '@/lib/router';
import { CoverageBar, Metric, EmptyState } from '@/components/glass/data';
import { Action } from '@/components/glass/actions';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { useTimeline } from './stats';
import {
  AnalysisBrowser,
  AnalysisHeader,
  AnalysisList,
  AnalysisRow,
  FilterMenu,
  QueryStatus,
  percent,
  useAnalysisParams,
  useValidSelection,
  YearChart,
} from './workspace';

function YearFilters({ from, to, years, apply }) {
  const { t } = useTranslation(['dashboard', 'common']);
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);
  const options = [
    { value: '', label: t('timeline.all') },
    ...years.map((year) => ({ value: year, label: year })),
  ];
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        apply(start, end);
      }}
    >
      <GlassSelect
        label={t('authors.yearFrom')}
        options={options.filter((o) => !end || !o.value || o.value <= end)}
        value={start}
        onValueChange={setStart}
      />
      <GlassSelect
        label={t('authors.yearTo')}
        options={options.filter((o) => !start || !o.value || o.value >= start)}
        value={end}
        onValueChange={setEnd}
      />
      <div className="dialog-footer">
        <Action size="sm" type="button" onClick={() => apply('', '')}>
          {t('common:reset')}
        </Action>
        <Action size="sm" primary type="submit">
          {t('common:apply')}
        </Action>
      </div>
    </form>
  );
}

function YearBrowser({ data }) {
  const { t, i18n } = useTranslation(['dashboard', 'common']);
  const [params, select] = useAnalysisParams();
  const current = new Date().getFullYear();
  const boundaries = new Set(data.years.map((row) => String(row.year)));
  if (boundaries.size && params.get('yearFrom') === String(current - 9))
    boundaries.add(String(current - 9));
  if (boundaries.size && params.get('yearTo') === String(current)) boundaries.add(String(current));
  let from = boundaries.has(params.get('yearFrom')) ? params.get('yearFrom') : '';
  let to = boundaries.has(params.get('yearTo')) ? params.get('yearTo') : '';
  if (from && to && from > to) {
    from = '';
    to = '';
  }
  const years = data.years.filter(
    (row) => (!from || row.year >= Number(from)) && (!to || row.year <= Number(to)),
  );
  const selected = years.find((row) => String(row.year) === params.get('year'));
  useValidSelection({ yearFrom: from, yearTo: to, year: selected?.year });
  const total = years.reduce((sum, row) => sum + row.count, 0);
  const peak = years.reduce((best, row) => (!best || row.count > best.count ? row : best), null);
  const span = years.length ? `${years[0].year} – ${years.at(-1).year}` : '—';
  const format = (value) => value.toLocaleString(i18n.language);
  function apply(start, end) {
    const keep =
      selected &&
      (!start || selected.year >= Number(start)) &&
      (!end || selected.year <= Number(end));
    select({ yearFrom: start, yearTo: end, year: keep ? selected.year : null });
  }
  return (
    <AnalysisBrowser
      label={t('timeline.choose')}
      title={t('timeline.distTitle')}
      selection={selected?.year}
      renderList={(close) => (
        <AnalysisList
          controls={
            <div className="library-controls">
              <h2 className="group-title flex-1">{t('timeline.colYear')}</h2>
              {(from || to) && (
                <Action size="sm" onClick={() => apply('', '')}>
                  {from || '…'} – {to || '…'} <X size={14} />
                </Action>
              )}
              <FilterMenu>
                {(dismiss) => (
                  <YearFilters
                    from={from}
                    to={to}
                    years={[...boundaries].sort()}
                    apply={(start, end) => {
                      apply(start, end);
                      dismiss();
                    }}
                  />
                )}
              </FilterMenu>
            </div>
          }
        >
          {[...years].reverse().map(({ year, count }) => (
            <AnalysisRow
              key={year}
              id={year}
              title={
                <span className="year-row">
                  {year}
                  <span>{format(count)}</span>
                </span>
              }
              selected={selected?.year === year}
              detail={<CoverageBar value={(100 * count) / Math.max(1, peak.count)} />}
              onSelect={() => {
                select({ year });
                close();
              }}
            />
          ))}
          {!years.length && <EmptyState title={t('noData')} />}
        </AnalysisList>
      )}
    >
      <header className="analysis-heading">
        <h2>{t('timeline.distTitle')}</h2>
        {(from || to) && (
          <Action size="sm" onClick={() => apply('', '')}>
            {t('timeline.all')} <X size={14} />
          </Action>
        )}
      </header>
      <div className="analysis-metrics timeline-metrics">
        <Metric label={t('timeline.totalPubs')} value={format(total)} />
        <Metric label={t('timeline.yearSpan')} value={span} />
        <Metric
          label={t('timeline.peakYear')}
          value={peak ? `${peak.year} (${format(peak.count)})` : '—'}
        />
      </div>
      <YearChart years={years} selected={selected?.year} onSelect={(year) => select({ year })} />
      {years.some((row) => row.year === current) && (
        <p className="analysis-caption">{t('overview.partial', { year: current })}</p>
      )}
      {selected && (
        <section className="analysis-section" aria-live="polite">
          <header className="analysis-heading">
            <h2>{t('timeline.yearTooltip', { year: selected.year })}</h2>
            <Action compact title={t('common:clear')} onClick={() => select({ year: null })}>
              <X />
            </Action>
          </header>
          <div className="analysis-line">
            <span>
              {t('timeline.selected', {
                count: format(selected.count),
                share: percent(selected.count, total, i18n.language),
              })}
            </span>
            <Link to={`/library?year=${selected.year}`}>
              {t('browse')}
              <ChevronRight size={15} />
            </Link>
          </div>
        </section>
      )}
      <section className="analysis-section">
        {['missing', 'invalid'].map((key) => (
          <Link key={key} className="analysis-line" to={`/library?yearStatus=${key}`}>
            {t(`timeline.${key}`)}{' '}
            <span>
              {format(data[`${key}Year`] ?? 0)} <ChevronRight size={15} />
            </span>
          </Link>
        ))}
      </section>
    </AnalysisBrowser>
  );
}

export function DashboardTimeline({ initialTimeline }) {
  const { t } = useTranslation('dashboard');
  const stats = useTimeline(initialTimeline);
  return (
    <>
      <AnalysisHeader title={t('nav.timeline')} queries={[stats]} />
      <QueryStatus query={stats} />
      {stats.data && <YearBrowser data={stats.data} />}
    </>
  );
}
