import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/components/glass/data';
import { SINGLE_SERIES_COLOR } from '@/lib/chartColors';

const width = 640;
const height = 280;
const padding = { top: 18, right: 12, bottom: 30, left: 52 };
const tick = { fontSize: 12, fill: 'var(--subtle)' };

function chartTicks(maximum) {
  return Array.from({ length: 5 }, (_, index) => Math.round((maximum * index) / 4));
}

function visibleLabels(length) {
  if (length <= 10) return new Set(Array.from({ length }, (_, index) => index));
  const every = Math.max(1, Math.ceil((length - 1) / 6));
  return new Set(
    Array.from({ length }, (_, index) => index).filter(
      (index) => index === 0 || index === length - 1 || index % every === 0,
    ),
  );
}

export function YearChart({ years, selected, onSelect }) {
  const { t, i18n } = useTranslation('dashboard');
  const [hovered, setHovered] = useState(null);
  if (!years.length) return <EmptyState title={t('journals.noYearData')} />;

  const current = new Date().getFullYear();
  const format = (n) => n.toLocaleString(i18n.language);
  const maximum = Math.max(1, ...years.map((entry) => entry.count));
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const categoryWidth = plotWidth / years.length;
  const barWidth = Math.min(72, categoryWidth * 0.72);
  const labels = visibleLabels(years.length);
  const ticks = chartTicks(maximum);
  const activate = (year) => onSelect?.(year);

  return (
    <div className="year-chart" aria-label={t('timeline.distTitle')}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img">
        <title>{t('timeline.distTitle')}</title>
        {ticks.map((value) => {
          const y = padding.top + plotHeight - (value / maximum) * plotHeight;
          return (
            <g key={value}>
              <line
                x1={padding.left}
                x2={width - padding.right}
                y1={y}
                y2={y}
                stroke="var(--line)"
              />
              <text x={padding.left - 8} y={y + 4} textAnchor="end" {...tick}>
                {format(value)}
              </text>
            </g>
          );
        })}
        {years.map(({ year, count }, index) => {
          const x = padding.left + index * categoryWidth + (categoryWidth - barWidth) / 2;
          const barHeight = (count / maximum) * plotHeight;
          const y = padding.top + plotHeight - barHeight;
          const opacity =
            selected && selected !== year ? 0.32 : year === current && !selected ? 0.58 : 1;
          return (
            <g
              key={year}
              role="button"
              tabIndex="0"
              aria-label={`${year}: ${format(count)}`}
              onClick={() => activate(year)}
              onMouseEnter={() => setHovered({ year, count, x: x + barWidth / 2, y })}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered({ year, count, x: x + barWidth / 2, y })}
              onBlur={() => setHovered(null)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  activate(year);
                }
              }}
            >
              <title>{`${year}: ${format(count)}`}</title>
              <rect
                x={x}
                y={y}
                width={barWidth}
                height={barHeight}
                rx="5"
                fill={SINGLE_SERIES_COLOR}
                fillOpacity={opacity}
              />
              {years.length <= 10 && (
                <text
                  className="year-count"
                  x={x + barWidth / 2}
                  y={Math.max(padding.top + 12, y - 7)}
                  textAnchor="middle"
                  {...tick}
                >
                  {format(count)}
                </text>
              )}
              {labels.has(index) && (
                <text x={x + barWidth / 2} y={height - 7} textAnchor="middle" {...tick}>
                  {year}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hovered && (
        <div
          className="year-chart-readout"
          style={{ left: `${(hovered.x / width) * 100}%`, top: `${(hovered.y / height) * 100}%` }}
        >
          <strong>{t('timeline.yearTooltip', { year: hovered.year })}</strong>
          <span>{format(hovered.count)}</span>
        </div>
      )}
    </div>
  );
}
