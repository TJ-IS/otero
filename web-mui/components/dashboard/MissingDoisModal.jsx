import { GlassButtonGroupItem } from '@/components/liquid-glass/glass-button-group';
import { EmptyState, ErrorState, Progress } from '@/components/glass/data';
import { Action, PanelDialog } from '@/components/glass/actions';
import { GlassInput } from '@/components/glass/actions';
import {
  GlassDialog,
  GlassDialogTitle,
  GlassDialogDescription,
} from '@/components/liquid-glass/glass-dialog';
import { toast } from '@/components/liquid-glass/glass-toast';
import { copyText } from '@/lib/clipboard';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Copy, Check, FileSearch } from 'lucide-react';
import { api } from '@/api/client';

const ROW_HEIGHT = 32;

function formatCount(n, lng) {
  return Number(n || 0).toLocaleString(lng || 'zh-CN');
}

export function MissingDoisModal({ open, onOpenChange, journal = null, year = null }) {
  const { t, i18n } = useTranslation(['dashboard', 'common']);
  const lng = i18n.language;
  const [dois, setDois] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const deferredQuery = useDeferredValue(query.trim().toLowerCase());
  const scrollRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setQuery('');
    setCopied(false);
    api
      .getStatsDoiCoverageMissing({ journal, year })
      .then((res) => {
        if (cancelled) return;
        setDois(res.dois || []);
        setTotal(res.total ?? (res.dois?.length || 0));
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err?.message || t('missingDois.loadFailed'));
        setDois([]);
        setTotal(0);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, journal, year, t]);

  const filtered = useMemo(() => {
    if (!deferredQuery) return dois;
    return dois.filter((d) => d.includes(deferredQuery));
  }, [dois, deferredQuery]);

  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  async function copyAll() {
    const text = (deferredQuery ? filtered : dois).join('\n');
    if (!text) return;
    try {
      await copyText(text);
      setCopied(true);
      toast.success(
        t('missingDois.copiedCount', {
          count: formatCount(deferredQuery ? filtered.length : dois.length, lng),
        }),
      );
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error(t('common:copyFailed'));
    }
  }

  async function copyOne(doi) {
    try {
      await copyText(doi);
      toast.success(t('missingDois.copiedOne'));
    } catch {
      toast.error(t('common:copyFailed'));
    }
  }

  const filterBits = [
    journal || null,
    year != null ? t('missingDois.year', { year }) : null,
  ].filter(Boolean);

  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <PanelDialog className="flex max-h-[85vh] max-w-2xl flex-col gap-0 p-0">
        <header className="dialog-heading border-b px-6 pb-3 pt-6">
          <GlassDialogTitle>{t('missingDois.title')}</GlassDialogTitle>
          <GlassDialogDescription>
            {t('missingDois.desc')}
            {filterBits.length ? ` · ${filterBits.join(' · ')}` : null}
            {!loading && !error ? t('missingDois.total', { count: formatCount(total, lng) }) : null}
          </GlassDialogDescription>
        </header>

        <div className="toolbar px-6 py-3 shadow-[inset_0_-0.5px_var(--line)]">
          <GlassInput
            clearable={false}
            type="search"
            value={query}
            onValueChange={(nextValue) => setQuery(nextValue)}
            placeholder={t('missingDois.filterPlaceholder')}
            aria-label={t('missingDois.filterPlaceholder')}
            className="min-w-0 flex-1 font-mono"
            disabled={loading || !!error}
          />
          <Action
            type="button"
            size="sm"
            onClick={copyAll}
            disabled={loading || !!error || filtered.length === 0}
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {deferredQuery ? t('missingDois.copyFiltered') : t('missingDois.copyAll')}
          </Action>
        </div>

        <div className="min-h-0 flex-1 px-2 pb-4 pt-2">
          {loading ? (
            <Progress variant="message" className="h-72" label={t('loading')} />
          ) : error ? (
            <ErrorState className="h-72" message={error} />
          ) : filtered.length === 0 ? (
            <EmptyState
              className="h-72"
              icon={FileSearch}
              title={dois.length === 0 ? t('missingDois.empty') : t('missingDois.noMatch')}
            />
          ) : (
            <div ref={scrollRef} className="list h-72 overflow-auto">
              <div
                style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}
              >
                {virtualizer.getVirtualItems().map((row) => {
                  const doi = filtered[row.index];
                  return (
                    <GlassButtonGroupItem
                      data-inline-action=""
                      key={doi}
                      className="group absolute left-0 flex w-full items-center justify-between gap-3 px-3 text-left font-mono text-[11px] hover:bg-[var(--wash)]"
                      style={{
                        height: ROW_HEIGHT,
                        transform: `translateY(${row.start}px)`,
                      }}
                      onClick={() => copyOne(doi)}
                      title={t('missingDois.clickCopy')}
                    >
                      <span className="min-w-0 truncate">{doi}</span>
                      <Copy className="muted size-3 shrink-0 opacity-40 transition-opacity group-hover:opacity-100" />
                    </GlassButtonGroupItem>
                  );
                })}
              </div>
            </div>
          )}
          {!loading && !error && deferredQuery && filtered.length > 0 ? (
            <p className="muted mt-2 px-1 text-[11px]">
              {t('missingDois.showing', {
                shown: formatCount(filtered.length, lng),
                total: formatCount(total, lng),
              })}
            </p>
          ) : null}
        </div>
      </PanelDialog>
    </GlassDialog>
  );
}
