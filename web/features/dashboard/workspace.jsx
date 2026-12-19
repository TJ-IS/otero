import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, ListFilter, List } from 'lucide-react';
import { useSearchParams } from '@/lib/router';
import { useIsMobile } from '@/hooks/useMediaQuery';
import { BrowserLayout, InspectorPane } from '@/features/library/BrowserLayout';
import { PageActions } from '@/components/page-actions';
import { Action, PanelDialog } from '@/components/glass/actions';
import { InlineAction } from '@/components/glass/toolbar';
import { RecordRow, ErrorState, Progress } from '@/components/glass/data';
import { GlassDialog, GlassDialogTitle } from '@/components/liquid-glass/glass-dialog';
import {
  GlassPopover,
  GlassPopoverTrigger,
  GlassPopoverContent,
  GlassPopoverTitle,
} from '@/components/liquid-glass/glass-popover';
import { StatsRefresh } from './stats';

const YearPlot = lazy(() => import('./YearChart').then((m) => ({ default: m.YearChart })));

export function YearChart(props) {
  return (
    <Suspense
      fallback={
        <div className="year-chart">
          <Progress />
        </div>
      }
    >
      <YearPlot {...props} />
    </Suspense>
  );
}

// An empty repeated parameter is an explicit empty selection. Omission restores defaults.
function withSelection(params, changes) {
  const next = new URLSearchParams(params);
  for (const [key, value] of Object.entries(changes)) {
    const current = params.getAll(key);
    if (Array.isArray(value)) {
      const entries = value.length ? value : [''];
      if (current.length === entries.length && current.every((v, i) => v === entries[i])) continue;
      next.delete(key);
      for (const entry of entries) next.append(key, entry);
    } else if (value == null || value === '') next.delete(key);
    else next.set(key, value);
  }
  return next;
}

export function useAnalysisParams() {
  const [params, setParams] = useSearchParams();
  function select(changes) {
    const next = withSelection(params, changes);
    if (next.toString() !== params.toString()) setParams(next, { scroll: false });
  }
  return [params, select];
}

// Validate shared links only after the relevant scope's data has loaded.
export function useValidSelection(changes) {
  const [params, setParams] = useSearchParams();
  const current = params.toString();
  const corrected = changes && withSelection(params, changes).toString();
  useEffect(() => {
    if (corrected != null && corrected !== current) setParams(corrected, { scroll: false });
  }, [corrected, current, setParams]);
}

export function AnalysisHeader({ title, queries = [], children }) {
  return (
    <>
      <h1 className="sr-only">{title}</h1>
      <PageActions>
        {queries.length > 0 && <StatsRefresh compact queries={queries} />}
        {children}
      </PageActions>
    </>
  );
}

export function QueryStatus({ query }) {
  if (query.error) return <ErrorState message={query.error.message} onRetry={query.refresh} />;
  return query.loading ? <Progress /> : null;
}

export function AnalysisBrowser({ label, title, selection, renderList, children }) {
  const mobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const scrollRef = useRef(null);
  useEffect(() => {
    scrollRef.current?.scrollTo(0, 0);
  }, [selection]);
  const close = () => setOpen(false);
  if (mobile)
    return (
      <div className="analysis mobile-analysis">
        <Action
          size="sm"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          className="analysis-choose"
        >
          <List size={16} />
          {label}
        </Action>
        <GlassDialog open={open} onOpenChange={setOpen}>
          <PanelDialog className="analysis-picker">
            <GlassDialogTitle>{label}</GlassDialogTitle>
            {renderList(close)}
          </PanelDialog>
        </GlassDialog>
        {children}
      </div>
    );
  return (
    <BrowserLayout className="analysis-browser" column={renderList(close)}>
      <InspectorPane label={title} scrollRef={scrollRef}>
        <div className="analysis">{children}</div>
      </InspectorPane>
    </BrowserLayout>
  );
}

export function AnalysisList({ controls, children, footer }) {
  return (
    <>
      <header className="library-header analysis-controls">{controls}</header>
      <div className="library-results">
        <div className="library-list">{children}</div>
      </div>
      {footer}
    </>
  );
}

export function AnalysisRow({ id, selected, onSelect, title, detail, children }) {
  const copy = useRef(null);
  useEffect(() => {
    if (selected) copy.current?.closest('.record')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  return (
    <RecordRow selected={selected} itemKey={id} className="analysis-row">
      {children}
      <div className="list-copy" ref={copy}>
        <InlineAction className="record-title" aria-pressed={selected} onClick={onSelect}>
          <span>{title}</span>
        </InlineAction>
        {detail}
      </div>
    </RecordRow>
  );
}

export function FilterMenu({ children }) {
  const { t } = useTranslation('common');
  const [open, setOpen] = useState(false);
  return (
    <GlassPopover open={open} onOpenChange={setOpen} tempo="quick">
      <GlassPopoverTrigger className="filter-trigger" aria-label={t('filters')}>
        <ListFilter />
      </GlassPopoverTrigger>
      <GlassPopoverContent className="library-filters" over="edge" align="end" sideOffset={8}>
        <GlassPopoverTitle>{t('filters')}</GlassPopoverTitle>
        {open && children(() => setOpen(false))}
      </GlassPopoverContent>
    </GlassPopover>
  );
}

export function Disclosure({ title, summary, children }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="analysis-disclosure"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <ChevronRight aria-hidden size={16} />
        {title}
        <span>{summary}</span>
      </summary>
      {open && children}
    </details>
  );
}

export function percent(count, total, locale) {
  if (count == null || !total) return '—';
  return (count / total).toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 });
}
