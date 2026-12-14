import {
  DataGrid,
  DataPanel,
  Metric,
  Progress,
  EmptyState,
  ErrorState,
  ChartReadout,
} from '@/components/glass/data';
import { Link, useNavigate } from '@/lib/router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/api/client';
import { SINGLE_SERIES_COLOR } from '@/lib/chartColors';
import { PageHeader } from '@/components/PageHeader';

export function DashboardTimeline() {
  const { t } = useTranslation(['dashboard', 'common']);
  const navigate = useNavigate();
  const { data: years, error, loading } = useAsync(() => api.getStatsYears(), []);

  const total = useMemo(() => (years || []).reduce((sum, y) => sum + y.count, 0), [years]);
  const span =
    years && years.length > 0 ? `${years[0].year} – ${years[years.length - 1].year}` : null;
  const peak = useMemo(() => {
    if (!years || years.length === 0) return null;
    return years.reduce((best, y) => (y.count > best.count ? y : best), years[0]);
  }, [years]);

  return (
    <div className="page page-stack">
      <PageHeader eyebrow={t('common:nav.dashboard')} title={t('nav.timeline')} />
      {loading && <Progress />}
      {error && <ErrorState message={t('loadFailed', { message: error.message })} />}

      {years && (
        <>
          <div className="stat-grid timeline-stats">
            <Metric label={t('timeline.totalPubs')} value={total} />
            <Metric label={t('timeline.yearSpan')} value={span || '—'} />
            <Metric
              label={t('timeline.peakYear')}
              value={peak ? `${peak.year} (${peak.count})` : '—'}
            />
          </div>

          <DataPanel>
            <header className="group-heading">
              <h2 className="group-title">{t('timeline.distTitle')}</h2>
              <div className="group-summary">{t('timeline.distDesc')}</div>
            </header>
            <div className="group-content">
              {years.length === 0 ? (
                <EmptyState className="h-64 py-0" title={t('noData')} />
              ) : (
                <>
                  <ResponsiveContainer width="100%" height={320}>
                    <BarChart data={years} margin={{ left: 0, right: 16, top: 8 }}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="hsl(var(--border))"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="year"
                        tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                        interval="preserveStartEnd"
                        minTickGap={16}
                      />
                      <YAxis
                        tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }}
                        allowDecimals={false}
                        width={40}
                      />
                      <Tooltip
                        content={
                          <ChartReadout yearLabel={(y) => t('timeline.yearTooltip', { year: y })} />
                        }
                      />
                      <Bar
                        cursor="pointer"
                        onClick={(entry) => {
                          const year = entry.payload?.year ?? entry.year;
                          if (year) navigate(`/library?year=${year}`);
                        }}
                        dataKey="count"
                        name={t('itemCount')}
                        fill={SINGLE_SERIES_COLOR}
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>

                  <div className="year-index">
                    <DataGrid>
                      <thead className="table-head--sticky">
                        <tr>
                          <th>{t('timeline.colYear')}</th>
                          <th className="text-right">{t('timeline.colCount')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {years.map((y) => (
                          <tr key={y.year}>
                            <td className="tabular-nums">
                              <Link prefetch={false} to={`/library?year=${y.year}`}>
                                {y.year}
                              </Link>
                            </td>
                            <td className="text-right tabular-nums">{y.count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </DataGrid>
                  </div>
                </>
              )}
            </div>
          </DataPanel>
        </>
      )}
    </div>
  );
}
