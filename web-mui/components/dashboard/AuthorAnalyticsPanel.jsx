import { GlassButtonGroupItem } from '@/components/liquid-glass/glass-button-group';
import {
  DataGrid,
  DataPanel,
  Progress,
  EmptyState,
  ErrorState,
  ChartReadout,
} from '@/components/glass/data';
import { useMemo } from 'react';
import { useNavigate } from '@/lib/router';
import { useTranslation } from 'react-i18next';
import {
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/api/client';
import { CATEGORICAL_COLORS, SINGLE_SERIES_COLOR } from '@/lib/chartColors';

function formatCount(n, lng) {
  return Number(n || 0).toLocaleString(lng || 'zh-CN');
}

const JOURNAL_SHORT = {
  'MIS Quarterly': 'MISQ',
  'Information Systems Research': 'ISR',
  'Journal of Management Information Systems': 'JMIS',
  'Journal of the Association for Information Systems': 'JAIS',
  'European Journal of Information Systems': 'EJIS',
  'Information Systems Journal': 'ISJ',
  'Information and Organization': 'I&O',
  'Decision Support Systems': 'DSS',
  'Journal of Information Technology': 'JIT',
  'The Journal of Strategic Information Systems': 'JSIS',
  'Information & Management': 'I&M',
};

export function AuthorAnalyticsPanel() {
  const navigate = useNavigate();
  const { t, i18n } = useTranslation('dashboard');
  const lng = i18n.language;
  const { data, loading, error } = useAsync(
    () => api.getAuthorAnalytics({ topN: 25, coreN: 5 }),
    [],
  );

  const typeData = useMemo(() => {
    if (!data?.creatorTypes) return [];
    return data.creatorTypes.map((row) => ({
      ...row,
      label: t(`authors.role.${row.type}`, { defaultValue: row.type }),
    }));
  }, [data, t]);

  if (loading) return <Progress label={t('authors.loadingStats')} />;

  if (error) {
    return (
      <div className="page py-8">
        <ErrorState message={t('loadFailed', { message: error.message })} />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="page py-8">
        <EmptyState title={t('noData')} />
      </div>
    );
  }

  return (
    <div className="page page-stack">
      <div className="muted">
        {t('authors.authorTotal', { count: formatCount(data.authorTotal, lng) })}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <DataPanel>
          <header className="group-heading">
            <h2 className="group-title">{t('authors.topAuthors')}</h2>
            <div className="group-summary">{t('authors.topAuthorsDesc')}</div>
          </header>
          <div className="group-content">
            <div className="max-h-[440px] overflow-auto">
              <DataGrid>
                <thead className="table-head--sticky">
                  <tr>
                    <th className="w-10">#</th>
                    <th>{t('authors.colScholar')}</th>
                    <th className="text-right">{t('authors.colPapers')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topAuthors.map((a, i) => (
                    <tr key={a.id}>
                      <td className="muted tabular-nums">{i + 1}</td>
                      <td>
                        <GlassButtonGroupItem
                          data-inline-action=""
                          className="hover:underline"
                          onClick={() => navigate(`/authors/${a.id}`)}
                        >
                          {a.name || t('authors.unnamed')}
                        </GlassButtonGroupItem>
                      </td>
                      <td className="text-right font-medium tabular-nums">{a.paperCount}</td>
                    </tr>
                  ))}
                </tbody>
              </DataGrid>
            </div>
          </div>
        </DataPanel>

        <div className="grid gap-4">
          <DataPanel>
            <header className="group-heading">
              <h2 className="group-title">{t('authors.rolesTitle')}</h2>
              <div className="group-summary">{t('authors.rolesDesc')}</div>
            </header>
            <div className="group-content">
              {typeData.length > 1 && (
                <ResponsiveContainer width="100%" height={170}>
                  <PieChart>
                    <Pie
                      data={typeData}
                      dataKey="count"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={44}
                      outerRadius={72}
                      paddingAngle={2}
                      strokeWidth={0}
                    >
                      {typeData.map((_, i) => (
                        <Cell key={i} fill={CATEGORICAL_COLORS[i % CATEGORICAL_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip content={<ChartReadout formatter={(v) => formatCount(v)} />} />
                  </PieChart>
                </ResponsiveContainer>
              )}
              <ul className="muted mt-1 space-y-1">
                {typeData.map((row, i) => (
                  <li key={row.type} className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="size-2 rounded-full"
                        style={{ background: CATEGORICAL_COLORS[i % CATEGORICAL_COLORS.length] }}
                      />
                      {row.label}
                    </span>
                    <span className="tabular-nums">{formatCount(row.count, lng)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </DataPanel>

          <DataPanel>
            <header className="group-heading">
              <h2 className="group-title">{t('authors.productivityTitle')}</h2>
              <div className="group-summary">{t('authors.productivityDesc')}</div>
            </header>
            <div className="group-content">
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={data.papersPerAuthor} margin={{ left: 0, right: 8 }}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="hsl(var(--border))"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                    allowDecimals={false}
                    width={32}
                  />
                  <Tooltip content={<ChartReadout formatter={(v) => formatCount(v)} />} />
                  <Bar
                    dataKey="count"
                    name={t('authors.authorCount')}
                    fill={SINGLE_SERIES_COLOR}
                    radius={[4, 4, 0, 0]}
                    barSize={22}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </DataPanel>
        </div>
      </div>

      <DataPanel>
        <header className="group-heading">
          <h2 className="group-title">{t('authors.collabTitle')}</h2>
          <div className="group-summary">{t('authors.collabDesc')}</div>
        </header>
        <div className="group-content">
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={data.collabSize} margin={{ left: 0, right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
              />
              <YAxis
                tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                allowDecimals={false}
                width={40}
              />
              <Tooltip content={<ChartReadout formatter={(v) => formatCount(v)} />} />
              <Bar
                dataKey="count"
                name={t('authors.paperCountSeries')}
                fill={CATEGORICAL_COLORS[2]}
                radius={[4, 4, 0, 0]}
                barSize={28}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </DataPanel>

      <DataPanel>
        <header className="group-heading">
          <h2 className="group-title">{t('authors.coreAuthorsTitle')}</h2>
          <div className="group-summary">{t('authors.coreAuthorsDesc')}</div>
        </header>
        <div className="group-content">
          {!data.journalCores?.length && <p className="muted">{t('noData')}</p>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(data.journalCores || []).map((jc) => (
              <DataPanel key={jc.journal} className="journal-ranking">
                <p className="mb-2 text-xs font-medium leading-snug" title={jc.journal}>
                  <span className="sm:hidden">{JOURNAL_SHORT[jc.journal] || jc.journal}</span>
                  <span className="hidden sm:inline">{jc.journal}</span>
                </p>
                {jc.authors.length === 0 ? (
                  <p className="muted text-[11px]">{t('noData')}</p>
                ) : (
                  <ol className="space-y-1">
                    {jc.authors.map((a, i) => (
                      <li key={a.id} className="flex items-baseline justify-between gap-2 text-xs">
                        <GlassButtonGroupItem
                          data-inline-action=""
                          className="min-w-0 truncate text-left hover:underline"
                          onClick={() => navigate(`/authors/${a.id}`)}
                        >
                          <span className="muted mr-1 tabular-nums">{i + 1}.</span>
                          {a.name || t('authors.unnamed')}
                        </GlassButtonGroupItem>
                        <span className="muted shrink-0 tabular-nums">{a.paperCount}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </DataPanel>
            ))}
          </div>
          {!data.journalCores?.length && <EmptyState title={t('noData')} />}
        </div>
      </DataPanel>
    </div>
  );
}
