'use client';

import { AlertCircle, CheckCircle2, FileSearch, Info, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { Action, Spinner } from './actions';
import { GlassCard } from '../liquid-glass/glass-card';
import { GlassLayer } from '../liquid-glass/glass-layer';
import { labelOptics, overlayGlass, selectionOptics } from './materials';

export function TintLayer({ selected = false }) {
  return (
    <GlassLayer
      material="tinted"
      swell={false}
      pull={false}
      optics={selected ? selectionOptics : labelOptics}
    />
  );
}

export function GlassSymbol({ className, children }) {
  return (
    <span data-glass-host="" aria-hidden className={cn('glass-symbol', className)}>
      <TintLayer />
      {children}
    </span>
  );
}

export function DataPanel({ className, loading, ...props }) {
  if (loading) return <Progress />;
  return <section className={cn('data-panel', className)} {...props} />;
}

export function DataGrid({ children, ...props }) {
  return (
    <div className="data-scroll" tabIndex={0}>
      <table {...props}>{children}</table>
    </div>
  );
}

export function RecordRow({ selected, itemKey, className, children }) {
  return (
    <article
      className={cn('record', className)}
      data-glass-host={selected ? '' : undefined}
      data-selected={selected || undefined}
      data-key={itemKey}
    >
      {selected && <TintLayer selected />}
      {children}
    </article>
  );
}

export function Metric({ label, icon, value, valueTitle, mono, sub, tone, className }) {
  return (
    <DataPanel className={cn('metric', className)} data-tone={tone}>
      <dl>
        <dt>
          {icon}
          {label}
        </dt>
        <dd className={mono ? 'font-mono' : undefined} title={valueTitle}>
          {typeof value === 'number' ? value.toLocaleString('en-US') : value}
        </dd>
        {sub && <dd>{sub}</dd>}
      </dl>
    </DataPanel>
  );
}

export function Status({ variant, children, className }) {
  return (
    <span data-glass-host="" className={cn('status inline-flex', className)} data-tone={variant}>
      <TintLayer />
      {children}
    </span>
  );
}

const symbols = { info: Info, error: AlertCircle, warning: TriangleAlert, success: CheckCircle2 };
export function Notice({ tone = 'info', className, children }) {
  const Icon = symbols[tone] || Info;
  return children ? (
    <aside
      data-glass-host=""
      role={tone === 'error' ? 'alert' : 'status'}
      data-tone={tone}
      className={cn('message', className)}
    >
      <TintLayer />
      <Icon aria-hidden size={18} />
      <div>{children}</div>
    </aside>
  ) : null;
}

export function CoverageBar({ value }) {
  const percent = Math.max(0, Math.min(Number(value) || 0, 100));
  return (
    <span aria-hidden className="coverage-bar">
      <span data-glass-host="" style={{ width: `${percent}%` }}>
        <TintLayer />
      </span>
    </span>
  );
}

export function Progress({ variant, label, className }) {
  const { t } = useTranslation('common');
  if (variant === 'message') {
    return (
      <div role="status" aria-busy="true" className={cn('progress-message', className)}>
        <Spinner />
        <span>{label || t('loading')}</span>
      </div>
    );
  }
  return (
    <span role="status" aria-busy="true" className="page-progress sr-only">
      {label || t('loading')}
    </span>
  );
}

export function EmptyState({
  title,
  description,
  icon: Icon = FileSearch,
  action,
  className,
  error,
  code,
  heading: Heading = 'h2',
}) {
  return (
    <section role={error ? 'alert' : 'status'} className={cn('state', className)}>
      <GlassSymbol>
        <Icon size={29} strokeWidth={1.6} />
      </GlassSymbol>
      {code && <span className="kicker">{code}</span>}
      <Heading>{title}</Heading>
      {description && <p>{description}</p>}
      {action}
    </section>
  );
}

export function ErrorState({ message, description, onRetry, action, className }) {
  const { t } = useTranslation('common');
  return (
    <EmptyState
      error
      icon={AlertCircle}
      className={className}
      title={message || t('unknownError')}
      description={description}
      action={
        onRetry ? (
          <Action size="sm" onClick={onRetry}>
            {t('retry')}
          </Action>
        ) : (
          action
        )
      }
    />
  );
}

export function ChartReadout({ active, payload, label, yearLabel, formatter, sort }) {
  if (!active || !payload?.length) return null;
  const series = sort ? [...payload].sort((left, right) => right.value - left.value) : payload;
  return (
    <GlassCard {...overlayGlass} className="readout rounded-2xl">
      <strong>{yearLabel ? yearLabel(label) : label}</strong>
      <dl>
        {series.map((entry, index) => (
          <div key={index}>
            <dt>
              <i style={{ background: entry.color || entry.fill }} />
              {entry.name || entry.payload?.label || entry.dataKey}
            </dt>
            <dd>{formatter ? formatter(entry.value) : entry.value}</dd>
          </div>
        ))}
      </dl>
    </GlassCard>
  );
}
