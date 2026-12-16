import { InlineAction, PageButtons } from '@/components/glass/toolbar';
import { EmptyState, ErrorState, Progress } from '@/components/glass/data';
import { Action, PanelDialog, QueryField } from '@/components/glass/actions';
import { useIsMobile } from '@/hooks/useMediaQuery';
import {
  GlassDialog,
  GlassDialogTitle,
  GlassDialogDescription,
} from '@/components/liquid-glass/glass-dialog';
import { toast } from '@/components/liquid-glass/glass-toast';
import { copyText } from '@/lib/clipboard';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Copy, Check, FileSearch } from 'lucide-react';
import { api } from '@/api/client';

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
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [copying, setCopying] = useState(false);
  const pageSize = 100;
  const scrollRef = useRef(null);
  const rowHeight = useIsMobile() ? 44 : 32;
  const needle = query.trim();
  useEffect(() => {
    setQuery('');
    setPage(1);
    setCopied(false);
  }, [open, journal, year]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setCopied(false);
    const timer = setTimeout(
      () => {
        api
          .getStatsDoiCoverageMissing({
            journal,
            year,
            page,
            pageSize,
            q: needle,
            signal: controller.signal,
          })
          .then((res) => {
            if (controller.signal.aborted) return;
            setDois(res.dois || []);
            setTotal(res.total || 0);
          })
          .catch((err) => {
            if (!controller.signal.aborted) setError(err.message);
          })
          .finally(() => {
            if (!controller.signal.aborted) setLoading(false);
          });
      },
      needle ? 180 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, journal, year, page, needle, attempt]);

  const virtualizer = useVirtualizer({
    count: dois.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 12,
  });
  useEffect(() => {
    virtualizer.measure();
  }, [rowHeight, virtualizer]);

  async function copyAll() {
    setCopying(true);
    try {
      const all =
        total > pageSize
          ? (await api.getStatsDoiCoverageMissing({ journal, year, q: needle })).dois
          : dois;
      await copyText(all.join('\n'));
      setCopied(true);
      toast.success(t('missingDois.copiedCount', { count: formatCount(all.length, lng) }));
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error(t('common:copyFailed'));
    } finally {
      setCopying(false);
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

        <div className="toolbar doi-filter">
          <QueryField
            type="search"
            value={query}
            onValueChange={(value) => {
              setPage(1);
              setQuery(value);
            }}
            placeholder={t('missingDois.filterPlaceholder')}
            aria-label={t('missingDois.filterPlaceholder')}
            inputClassName="font-mono"
            disabled={copying}
          />
          <Action
            type="button"
            onClick={copyAll}
            disabled={copying || loading || !!error || !dois.length}
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {needle ? t('missingDois.copyFiltered') : t('missingDois.copyAll')}
          </Action>
        </div>

        <div className="min-h-0 flex-1 px-2 pb-4 pt-2">
          {loading ? (
            <Progress variant="message" className="h-72" label={t('loading')} />
          ) : error ? (
            <ErrorState className="h-72" message={error} onRetry={() => setAttempt((x) => x + 1)} />
          ) : dois.length === 0 ? (
            <EmptyState
              className="h-72"
              icon={FileSearch}
              title={!needle ? t('missingDois.empty') : t('missingDois.noMatch')}
            />
          ) : (
            <div ref={scrollRef} className="list h-72 overflow-auto">
              <div
                style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}
              >
                {virtualizer.getVirtualItems().map((row) => {
                  const doi = dois[row.index];
                  return (
                    <InlineAction
                      key={doi}
                      className="group absolute left-0 flex w-full items-center justify-between gap-3 px-3 text-left font-mono text-[11px] hover:bg-[var(--wash)]"
                      style={{
                        height: rowHeight,
                        transform: `translateY(${row.start}px)`,
                      }}
                      onClick={() => copyOne(doi)}
                      title={t('missingDois.clickCopy')}
                    >
                      <span className="min-w-0 truncate">{doi}</span>
                      <Copy className="muted size-3 shrink-0 opacity-40 transition-opacity group-hover:opacity-100" />
                    </InlineAction>
                  );
                })}
              </div>
            </div>
          )}
          {total > pageSize && (
            <div className="panel-footer">
              <span>
                {page} / {Math.ceil(total / pageSize)}
              </span>
              <PageButtons
                label={t('missingDois.title')}
                loading={loading || copying}
                page={page}
                totalPages={Math.ceil(total / pageSize)}
                onChange={setPage}
              />
            </div>
          )}
        </div>
      </PanelDialog>
    </GlassDialog>
  );
}
