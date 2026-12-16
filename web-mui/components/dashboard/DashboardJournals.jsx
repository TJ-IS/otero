import {
  CoverageBar,
  DataPanel,
  Progress,
  EmptyState,
  ErrorState,
  ChartReadout,
} from '@/components/glass/data';
import { Link } from '@/lib/router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/api/client';
import { UNFILED } from '@/lib/items';
import { CATEGORICAL_COLORS } from '@/lib/chartColors';
import { BasketCoveragePanel } from '@/components/dashboard/BasketCoveragePanel';
import { PageHeader } from '@/components/PageHeader';

function displayJournalName(name, t) {
  return name === UNFILED ? t('common:unfiled') : name;
}

export function DashboardJournals() {
  const { t } = useTranslation(['dashboard', 'common']);
  const { data: journals, error, loading } = useAsync(() => api.getStatsJournals(), []);
  const coverage = useAsync(() => api.getStatsDoiCoverageBreakdown(), []);

  const chartData = useMemo(() => {
    if (!journals) return [];
    return journals
      .map((j) => ({
        name: displayJournalName(j.name, t),
        count: j.itemCount,
        isUnfiled: j.name === UNFILED,
      }))
      .sort((a, b) => b.count - a.count);
  }, [journals, t]);

  // Journals to show in the year trend (excluding the UNFILED catchall)
  const trendJournals = useMemo(() => {
    if (!journals) return [];
    return journals.filter((j) => j.name !== UNFILED);
  }, [journals]);

  // Pivot to wide format: [{year, "MIS Quarterly": N, "ISR": M, ...}]
  const trendData = useMemo(() => {
    if (!trendJournals.length) return [];
    const yearSet = new Set();
    for (const j of trendJournals) {
      for (const y of j.years) yearSet.add(y.year);
    }
    const years = [...yearSet].sort((a, b) => a - b);
    return years.map((year) => {
      const row = { year };
      for (const j of trendJournals) {
        const entry = j.years.find((y) => y.year === year);
        row[j.name] = entry ? entry.count : 0;
      }
      return row;
    });
  }, [trendJournals]);

  return (
    <div className="page page-stack">
      <PageHeader eyebrow={t('common:nav.dashboard')} title={t('nav.journals')} />
      {(loading || coverage.loading) && <Progress />}
      {!coverage.loading &&
        (coverage.data?.configured === false ? (
          <p className="group-summary">{t('common:scope.noTargets')}</p>
        ) : (
          <BasketCoveragePanel data={coverage.data} error={coverage.error} />
        ))}
      {error && <ErrorState message={t('loadFailed', { message: error.message })} />}

      {journals && !coverage.loading && (
        <>
          <DataPanel>
            <header className="group-heading">
              <h2 className="group-title">{t('journals.countTitle')}</h2>
              <div className="group-summary">{t('journals.countDesc')}</div>
            </header>
            <div className="group-content">
              <dl className="distribution journal-totals">
                {chartData.map((row) => (
                  <div key={row.name}>
                    <dt>
                      {row.isUnfiled ? (
                        row.name
                      ) : (
                        <Link
                          prefetch={false}
                          to={`/library?journal=${encodeURIComponent(row.name)}`}
                        >
                          {row.name}
                        </Link>
                      )}
                    </dt>
                    <dd>
                      <CoverageBar value={(row.count * 100) / Math.max(1, chartData[0].count)} />
                      <span>{row.count.toLocaleString()}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </DataPanel>

          <DataPanel>
            <header className="group-heading">
              <h2 className="group-title">{t('journals.trendTitle')}</h2>
              <div className="group-summary">{t('journals.trendDesc')}</div>
            </header>
            <div className="group-content">
              {trendData.length === 0 ? (
                <EmptyState className="h-64 py-0" title={t('journals.noYearData')} />
              ) : (
                <ResponsiveContainer width="100%" height={360}>
                  <LineChart data={trendData} margin={{ left: 0, right: 16, top: 8, bottom: 8 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="hsl(var(--border))"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="year"
                      tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                      interval="preserveStartEnd"
                      minTickGap={20}
                    />
                    <YAxis
                      tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }}
                      allowDecimals={false}
                      width={40}
                    />
                    <Tooltip
                      content={
                        <ChartReadout
                          sort
                          yearLabel={(y) => t('journals.yearLabel', { year: y })}
                        />
                      }
                    />
                    <Legend
                      iconType="circle"
                      wrapperStyle={{ fontSize: 11 }}
                      formatter={(value) => (
                        <span className="muted" style={{ fontSize: 11 }}>
                          {value}
                        </span>
                      )}
                    />
                    {trendJournals.map((j, i) => (
                      <Line
                        key={j.name}
                        type="monotone"
                        dataKey={j.name}
                        stroke={CATEGORICAL_COLORS[i % CATEGORICAL_COLORS.length]}
                        strokeWidth={2}
                        strokeDasharray={i >= CATEGORICAL_COLORS.length ? '5 3' : undefined}
                        dot={false}
                        activeDot={{ r: 4 }}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
          </DataPanel>
        </>
      )}
    </div>
  );
}
