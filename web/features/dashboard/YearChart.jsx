import { useTranslation } from 'react-i18next';
import {
  BarChart,
  Bar,
  Cell,
  LabelList,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartReadout, EmptyState } from '@/components/glass/data';
import { SINGLE_SERIES_COLOR } from '@/lib/chartColors';

const tick = { fontSize: 12, fill: 'var(--subtle)' };

export function YearChart({ years, selected, onSelect }) {
  const { t, i18n } = useTranslation('dashboard');
  if (!years.length) return <EmptyState title={t('journals.noYearData')} />;
  const current = new Date().getFullYear();
  const format = (n) => n.toLocaleString(i18n.language);
  return (
    <div className="year-chart" aria-label={t('timeline.distTitle')}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <BarChart
          data={years}
          margin={{ left: 0, right: 12, top: 16, bottom: 0 }}
          barCategoryGap="17%"
        >
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis
            dataKey="year"
            axisLine={false}
            tickLine={false}
            tickMargin={10}
            tick={tick}
            interval="preserveStartEnd"
            minTickGap={12}
          />
          <YAxis
            tickFormatter={format}
            width={52}
            tick={tick}
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
          />
          <Tooltip
            cursor={{ fill: 'var(--wash)' }}
            content={
              <ChartReadout
                yearLabel={(year) => t('timeline.yearTooltip', { year })}
                formatter={format}
              />
            }
          />
          <Bar
            dataKey="count"
            name={t('itemCount')}
            maxBarSize={72}
            radius={[5, 5, 0, 0]}
            fill={SINGLE_SERIES_COLOR}
            isAnimationActive={false}
            cursor="pointer"
            onClick={(entry) => onSelect(entry.payload?.year ?? entry.year)}
          >
            {years.length <= 10 && (
              <LabelList
                className="year-count"
                dataKey="count"
                position="top"
                fontSize={12}
                fill="var(--subtle)"
                formatter={format}
              />
            )}
            {years.map(({ year }) => (
              <Cell
                key={year}
                fillOpacity={
                  selected && selected !== year ? 0.32 : year === current && !selected ? 0.58 : 1
                }
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
