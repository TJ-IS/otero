import { PageButtons, ToolbarGroup, GlassButtonGroupItem } from '@/components/glass/toolbar';
import { GlassBadge } from '@/components/liquid-glass/glass-badge';
import { GlassTabs } from '@/components/liquid-glass/glass-tabs';
import { DataGrid, Status, EmptyState, Progress } from '@/components/glass/data';
import { Action, PanelDialog } from '@/components/glass/actions';
import {
  GlassDialog,
  GlassDialogTitle,
  GlassDialogDescription,
} from '@/components/liquid-glass/glass-dialog';
import { toast } from '@/components/liquid-glass/glass-toast';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  RefreshCw,
  ExternalLink,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Clock,
  ListChecks,
  RotateCcw,
} from 'lucide-react';
import { api } from '@/api/client';
import { useAuth } from '@/contexts/AuthContext';

const POLL_MS = 3000;
const PAGE_SIZE = 50;
const ACTIVE_STATES = ['submitting', 'pending', 'running', 'converting'];
const ACTIVE = new Set(ACTIVE_STATES);

const FILTER_IDS = ['all', 'active', 'done', 'failed'];

const STATE_ICONS = {
  idle: Clock,
  submitting: Loader2,
  pending: Loader2,
  running: Loader2,
  converting: Loader2,
  done: CheckCircle2,
  failed: AlertCircle,
};

const STATE_VARIANTS = {
  idle: 'secondary',
  submitting: 'secondary',
  pending: 'secondary',
  running: 'secondary',
  converting: 'secondary',
  done: 'default',
  failed: 'destructive',
};

const STATE_PULSE = new Set(['submitting', 'pending', 'running', 'converting']);

function StateBadge({ state }) {
  const { t } = useTranslation('item');
  const Icon = STATE_ICONS[state] || STATE_ICONS.idle;
  const pulse = STATE_PULSE.has(state);
  return (
    <Status
      variant={STATE_VARIANTS[state] || 'secondary'}
      className="inline-flex items-center gap-1 font-normal"
    >
      <Icon className={`size-3 ${pulse ? 'animate-spin' : ''}`} />
      {t(`fulltextStatus.${state}`, { defaultValue: state })}
    </Status>
  );
}

function fmtTime(s) {
  if (!s) return '—';
  return s.replace('T', ' ').slice(0, 19);
}

export const MineruTaskLog = memo(function MineruTaskLog({ open, onOpenChange, onSelectItem }) {
  const { t } = useTranslation(['library', 'item', 'common']);
  const { canEdit } = useAuth();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState(null);
  const [bulkRetrying, setBulkRetrying] = useState(false);
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [counts, setCounts] = useState({});
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);

  const filters = useMemo(
    () =>
      FILTER_IDS.map((id) => ({
        id,
        label: t(`mineru.filter${id.charAt(0).toUpperCase()}${id.slice(1)}`),
      })),
    [t],
  );

  const activeCount = ACTIVE_STATES.reduce((n, s) => n + (counts[s] || 0), 0);
  useEffect(() => {
    if (!open || !canEdit) return;
    let timer, controller;
    function stop() {
      clearTimeout(timer);
      controller?.abort();
    }
    async function load() {
      stop();
      if (document.hidden) return;
      controller = new AbortController();
      const { signal } = controller;
      setLoading(true);
      try {
        const result = await api.listFulltextPending({ filter, page, pageSize: PAGE_SIZE, signal });
        if (signal.aborted) return;
        const pages = Math.max(1, result.totalPages || 1);
        if (page > pages) {
          setPage(pages);
          return;
        }
        setRows(result.items || []);
        setTotal(result.total || 0);
        setTotalPages(pages);
        setCounts(result.counts || {});
        if (ACTIVE_STATES.some((state) => result.counts?.[state] > 0))
          timer = setTimeout(load, POLL_MS);
      } catch (err) {
        if (!signal.aborted) toast.error(t('mineru.loadListFailed', { message: err.message }));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    load();
    document.addEventListener('visibilitychange', load);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', load);
    };
  }, [open, canEdit, page, filter, revision, t]);
  useEffect(() => {
    setRows([]);
  }, [page, filter, open]);

  const retry = useCallback(
    async (key) => {
      if (!canEdit) {
        toast.error(t('common:connectWhitelistFirst'));
        return;
      }
      setBusyKey(key);
      try {
        await api.parseFulltext(key, { force: true });
        toast.success(t('mineru.resubmitted', { key }));
        refresh();
      } catch (err) {
        toast.error(t('mineru.retryFailed', { message: err.message }));
      } finally {
        setBusyKey(null);
      }
    },
    [refresh, canEdit, t],
  );

  const retryAllFailed = useCallback(async () => {
    if (!canEdit) {
      toast.error(t('common:connectWhitelistFirst'));
      return;
    }
    setBulkRetrying(true);
    try {
      const r = await api.retryFailedFulltext();
      const s = r?.summary;
      if (!s || s.queued === 0) {
        toast.info(t('mineru.noRetryable'));
      } else {
        toast.success(t('mineru.bulkRequeued', { count: s.queued }));
      }
      refresh();
    } catch (err) {
      toast.error(t('mineru.bulkRetryFailed', { message: err.message }));
    } finally {
      setBulkRetrying(false);
    }
  }, [refresh, canEdit, t]);

  const viewItem = useCallback(
    (key) => {
      onSelectItem?.(key);
      onOpenChange?.(false);
    },
    [onSelectItem, onOpenChange],
  );

  const changeFilter = useCallback((f) => {
    setFilter(f);
    setPage(1);
  }, []);

  const filterCount = (id) => {
    if (id === 'all') return Object.values(counts).reduce((sum, count) => sum + count, 0);
    if (id === 'active') return activeCount;
    return counts[id] || 0;
  };

  return (
    <GlassDialog open={open && canEdit} onOpenChange={onOpenChange}>
      <PanelDialog className="max-w-5xl w-[calc(100%-2rem)] max-h-[85vh] flex flex-col p-0">
        <header className="dialog-heading px-6 pt-6 pb-3 border-b">
          <GlassDialogTitle className="flex items-center gap-2">
            <ListChecks className="size-5" />
            {t('mineru.title')}
            {activeCount > 0 && <GlassBadge>{String(activeCount)}</GlassBadge>}
          </GlassDialogTitle>
          <GlassDialogDescription className="dialog-description">
            {t('mineru.totalTasks', { total })}
            {activeCount > 0 && (
              <span className="text-[var(--accent)]">
                {t('mineru.activeCount', { count: activeCount })}
              </span>
            )}
            {counts.done > 0 && (
              <span className="text-[var(--green)]">
                {t('mineru.doneCount', { count: counts.done })}
              </span>
            )}
            {counts.failed > 0 && (
              <span className="text-[var(--red)]">
                {t('mineru.failedCount', { count: counts.failed })}
              </span>
            )}
            {activeCount > 0 && (
              <span className="ml-2 text-xs">
                {t('mineru.autoRefresh', { seconds: POLL_MS / 1000 })}
              </span>
            )}
          </GlassDialogDescription>
        </header>

        <div className="segments">
          <GlassTabs
            value={filter}
            onValueChange={changeFilter}
            aria-label={t('mineru.title')}
            options={filters.map((entry) => ({
              value: entry.id,
              label: `${entry.label} ${filterCount(entry.id)}`,
            }))}
          />
        </div>

        <div className="dialog-toolbar">
          <span>
            {loading
              ? t('common:loading')
              : t('mineru.updatedAt', { time: new Date().toLocaleTimeString() })}
          </span>
          <div className="flex items-center gap-2">
            {canEdit && counts.failed > 0 && (
              <Action
                size="sm"
                onClick={retryAllFailed}
                disabled={bulkRetrying || loading || Boolean(busyKey)}
                title={t('mineru.retryAllTitle', { count: counts.failed })}
                loading={bulkRetrying}
                icon={<RotateCcw />}
                iconPosition="start"
              >
                {t('mineru.retryAll', { count: counts.failed })}
              </Action>
            )}
            <Action
              size="sm"
              onClick={refresh}
              disabled={loading}
              title={t('common:refresh')}
              loading={loading}
              icon={<RefreshCw />}
              iconPosition="start"
            >
              {t('common:refresh')}
            </Action>
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          {loading && !rows.length ? (
            <Progress variant="message" />
          ) : rows.length === 0 ? (
            <EmptyState
              className="h-48"
              icon={ListChecks}
              title={total === 0 ? t('mineru.emptyAll') : t('mineru.emptyFiltered')}
            />
          ) : (
            <DataGrid className="min-w-[980px]">
              <thead className="table-head--sticky">
                <tr>
                  <th>{t('mineru.colStatus')}</th>
                  <th>{t('mineru.colTitle')}</th>
                  <th className="w-20">{t('mineru.colModel')}</th>
                  <th className="w-28">{t('mineru.colProgress')}</th>
                  <th className="w-40">{t('mineru.colSubmitted')}</th>
                  <th className="w-40">{t('mineru.colFinished')}</th>
                  <th className="w-24">{t('mineru.colActions')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const isActive = ACTIVE.has(r.state);
                  return (
                    <tr key={r.itemKey} className="align-top">
                      <td>
                        <StateBadge state={r.state} />
                      </td>
                      <td className="max-w-[280px]">
                        <div className="truncate font-medium" title={r.title || t('item:untitled')}>
                          {r.title || t('item:untitled')}
                        </div>
                        <div className="muted font-mono text-[10.5px]">{r.itemKey}</div>
                        {r.state === 'failed' && r.errMsg && (
                          <div
                            className="mt-1 line-clamp-2 text-[11px] text-[var(--red)]"
                            title={r.errMsg}
                          >
                            {r.errMsg}
                          </div>
                        )}
                      </td>
                      <td className="muted text-[11px]">{r.modelVersion || '—'}</td>
                      <td className="muted text-[11px] tabular-nums">
                        {isActive && r.totalPages
                          ? `${r.extractedPages ?? 0} / ${r.totalPages}`
                          : '—'}
                      </td>
                      <td className="muted text-[11px] tabular-nums">{fmtTime(r.submittedAt)}</td>
                      <td className="muted text-[11px] tabular-nums">{fmtTime(r.completedAt)}</td>
                      <td>
                        <ToolbarGroup aria-label={r.itemKey} size="sm">
                          <GlassButtonGroupItem
                            className="tool-icon"
                            onClick={() => viewItem(r.itemKey)}
                            title={t('mineru.openDetail')}
                            aria-label={t('mineru.openDetail')}
                          >
                            <ExternalLink />
                          </GlassButtonGroupItem>
                          {canEdit && r.state === 'failed' && (
                            <GlassButtonGroupItem
                              className="tool-icon"
                              onClick={() => retry(r.itemKey)}
                              disabled={Boolean(busyKey) || bulkRetrying}
                              title={t('mineru.retry')}
                              aria-label={t('mineru.retry')}
                              aria-busy={busyKey === r.itemKey}
                            >
                              {busyKey === r.itemKey ? (
                                <Loader2 className="animate-spin" />
                              ) : (
                                <RefreshCw />
                              )}
                            </GlassButtonGroupItem>
                          )}
                        </ToolbarGroup>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </DataGrid>
          )}
        </div>

        {total > 0 && (
          <div className="dialog-footerbar">
            <span>{t('mineru.pageInfo', { page, totalPages, pageSize: PAGE_SIZE })}</span>
            <PageButtons
              label={t('mineru.pageInfo', { page, totalPages, pageSize: PAGE_SIZE })}
              page={page}
              totalPages={totalPages}
              onChange={setPage}
              loading={loading}
            />
          </div>
        )}
      </PanelDialog>
    </GlassDialog>
  );
});
