import { InlineAction } from '@/components/glass/toolbar';
import {
  CoverageBar,
  DataGrid,
  DataPanel,
  ErrorState,
  ChartReadout,
} from '@/components/glass/data';
import { Action } from '@/components/glass/actions';
import { Fragment, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { ChevronRight } from 'lucide-react';
import { CATEGORICAL_COLORS } from '@/lib/chartColors';
import { MissingDoisModal } from '@/features/dashboard/MissingDoisModal';
import { useScope } from '@/components/scope-provider';
import { Disclosure } from './workspace';

const UNRECOGNIZED = '未识别';

function formatCount(n, lng) {
  return Number(n || 0).toLocaleString(lng || 'zh-CN');
}

function displayJournalName(name, t) {
  return name === UNRECOGNIZED ? t('basket.unrecognized') : name;
}

export function BasketCoveragePanel({ data, error }) {
  const { t, i18n } = useTranslation('dashboard');
  const lng = i18n.language;
  const { journals } = useScope();
  const shortName = (name) =>
    journals.find((j) => j.name === name)?.abbr || displayJournalName(name, t);
  const [missingFilter, setMissingFilter] = useState(null); // { journal, year } | null
  const [selectedJournal, setSelectedJournal] = useState(null);

  const rows = useMemo(() => {
    if (!data) return [];
    const list = [...(data.journals || [])];
    if (data.unattributed) list.push(data.unattributed);
    return list.sort((a, b) => b.missing - a.missing || b.target - a.target);
  }, [data]);

  const selected = useMemo(() => {
    if (!selectedJournal || !data) return null;
    return rows.find((r) => r.name === selectedJournal) || null;
  }, [selectedJournal, rows, data]);

  const yearChartData = selected?.years || [];
  const missingYears = yearChartData.filter((row) => row.year != null && row.missing > 0);
  return (
    <>
      <DataPanel>
        <header className="group-heading">
          <h2 className="group-title">{t('basket.title')}</h2>
          <div className="group-summary">{t('basket.desc')}</div>
        </header>
        <div className="group-content space-y-6">
          {error ? (
            <ErrorState
              className="h-48 py-0"
              message={t('loadFailed', { message: error.message })}
            />
          ) : (
            <>
              <DataGrid className="coverage-table">
                <thead>
                  <tr>
                    <th>{t('basket.colJournal')}</th>
                    <th className="text-right">{t('basket.colTarget')}</th>
                    <th className="text-right">{t('basket.colCollected')}</th>
                    <th className="text-right">{t('basket.colMissing')}</th>
                    <th className="text-right">{t('basket.colCoverage')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const active = selectedJournal === r.name;
                    return (
                      <Fragment key={r.name}>
                        <tr data-selected={active || undefined}>
                          <td>
                            <InlineAction
                              className="journal-disclosure"
                              aria-expanded={active}
                              onClick={() => setSelectedJournal(active ? null : r.name)}
                            >
                              <ChevronRight size={14} />
                              <span className="hidden sm:inline">
                                {displayJournalName(r.name, t)}
                              </span>
                              <span className="sm:hidden">{shortName(r.name)}</span>
                            </InlineAction>
                          </td>
                          <td className="text-right tabular-nums">{formatCount(r.target, lng)}</td>
                          <td className="text-right tabular-nums text-[hsl(var(--chart-good))]">
                            {formatCount(r.collected, lng)}
                          </td>
                          <td className="text-right">
                            <InlineAction
                              className="tabular-nums text-[hsl(var(--chart-1))] hover:underline disabled:no-underline disabled:opacity-40"
                              aria-label={`${t('basket.colMissing')} · ${r.name} · ${r.missing}`}
                              disabled={!r.missing}
                              onClick={() => setMissingFilter({ journal: r.name, year: null })}
                            >
                              {formatCount(r.missing, lng)}
                            </InlineAction>
                          </td>
                          <td className="text-right">
                            <div className="inline-flex min-w-[4.5rem] flex-col items-end gap-1">
                              <span className="tabular-nums font-medium">{r.coveragePct}%</span>
                              <CoverageBar value={r.coveragePct} />
                            </div>
                          </td>
                        </tr>
                        {active && selected && (
                          <tr>
                            <td colSpan={5}>
                              <DataPanel className="space-y-3">
                                <div className="flex flex-wrap items-baseline justify-between gap-2">
                                  <div>
                                    <p className="text-sm font-medium">
                                      {displayJournalName(selected.name, t)}
                                    </p>
                                    <p className="muted text-[11px]">{t('basket.yearBreakdown')}</p>
                                  </div>
                                  <Action
                                    type="button"
                                    size="sm"
                                    disabled={!selected.missing}
                                    onClick={() =>
                                      setMissingFilter({ journal: selected.name, year: null })
                                    }
                                  >
                                    {t('basket.allMissing', {
                                      count: formatCount(selected.missing, lng),
                                    })}
                                  </Action>
                                </div>
                                {yearChartData.length === 0 ? (
                                  <p className="muted py-8 text-center text-[13px]">
                                    {t('basket.noYearSplit')}
                                  </p>
                                ) : (
                                  <ResponsiveContainer width="100%" height={280}>
                                    <BarChart
                                      data={yearChartData}
                                      margin={{ left: 0, right: 8, top: 8 }}
                                    >
                                      <CartesianGrid
                                        strokeDasharray="3 3"
                                        stroke="hsl(var(--border))"
                                        vertical={false}
                                      />
                                      <XAxis
                                        dataKey="year"
                                        tick={{
                                          fontSize: 11,
                                          fill: 'hsl(var(--muted-foreground))',
                                        }}
                                        interval="preserveStartEnd"
                                        minTickGap={16}
                                      />
                                      <YAxis
                                        tick={{
                                          fontSize: 11,
                                          fill: 'hsl(var(--muted-foreground))',
                                        }}
                                        allowDecimals={false}
                                        width={36}
                                      />
                                      <Tooltip
                                        content={
                                          <ChartReadout formatter={(v) => formatCount(v, lng)} />
                                        }
                                      />
                                      <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                                      <Bar
                                        dataKey="collected"
                                        name={t('basket.colCollected')}
                                        stackId="y"
                                        fill="hsl(var(--chart-good))"
                                        barSize={14}
                                      />
                                      <Bar
                                        dataKey="missing"
                                        name={t('basket.colMissing')}
                                        stackId="y"
                                        fill={CATEGORICAL_COLORS[0]}
                                        barSize={14}
                                        cursor="pointer"
                                        onClick={(barData) => {
                                          const row = barData?.payload || barData;
                                          if (row?.year != null && row.missing > 0) {
                                            setMissingFilter({
                                              journal: selected.name,
                                              year: row.year,
                                            });
                                          }
                                        }}
                                      />
                                    </BarChart>
                                  </ResponsiveContainer>
                                )}
                                {missingYears.length > 0 && (
                                  <Disclosure title={t('basket.missingYears')}>
                                    {missingYears.map(({ year, missing }) => (
                                      <InlineAction
                                        key={year}
                                        className="analysis-line inline-link w-full"
                                        onClick={() =>
                                          setMissingFilter({ journal: selected.name, year })
                                        }
                                      >
                                        {t('journals.yearLabel', { year })}
                                        <span>
                                          {formatCount(missing, lng)} <ChevronRight size={14} />
                                        </span>
                                      </InlineAction>
                                    ))}
                                  </Disclosure>
                                )}
                              </DataPanel>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </DataGrid>
            </>
          )}
        </div>
      </DataPanel>

      <MissingDoisModal
        open={!!missingFilter}
        onOpenChange={(open) => {
          if (!open) setMissingFilter(null);
        }}
        journal={missingFilter?.journal || null}
        year={missingFilter?.year ?? null}
      />
    </>
  );
}
