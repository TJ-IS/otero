import { overlayGlass } from '@/components/glass/materials';
import { DataPanel, Metric, Status, Notice, Progress, ErrorState } from '@/components/glass/data';
import { Action, Tick } from '@/components/glass/actions';
import {
  GlassDialog,
  GlassDialogContent,
  GlassDialogClose,
  GlassDialogTitle,
  GlassDialogDescription,
  GlassDialogFooter,
} from '@/components/liquid-glass/glass-dialog';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from '@/lib/router';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Database,
  HardDrive,
  RefreshCw,
  Loader2,
  AlertCircle,
  ExternalLink,
  Trash2,
} from 'lucide-react';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/api/client';
import { PageHeader } from '@/components/PageHeader';

function TruncatedNote({ truncated, listCap, total }) {
  const { t } = useTranslation('admin');
  if (!truncated) return null;
  return <p className="muted small px-1">{t('reconcile.listCap', { cap: listCap, total })}</p>;
}

function VirtualMissingList({ items }) {
  const { t } = useTranslation('admin');
  const parentRef = useRef(null);
  const rows = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 56,
    overscan: 8,
  });

  return (
    <div ref={parentRef} className="max-h-[32rem] overflow-y-auto">
      <div className="relative w-full" style={{ height: `${rows.getTotalSize()}px` }}>
        {rows.getVirtualItems().map((row) => {
          const item = items[row.index];
          return (
            <div
              key={`${item.key}-${item.path}-${row.index}`}
              ref={rows.measureElement}
              data-index={row.index}
              className="absolute left-0 top-0 flex w-full items-center justify-between gap-3 py-2 shadow-[inset_0_-0.5px_var(--line)]"
              style={{ transform: `translateY(${row.start}px)` }}
            >
              <div className="min-w-0">
                <Link
                  to={`/items/${item.key}`}
                  className="inline-link font-mono text-[11.5px] hover:underline"
                >
                  {item.key} <ExternalLink className="size-3" />
                </Link>
                <p className="muted truncate font-mono text-[11px]">{item.path}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Status variant="secondary">{item.type || 'attachment'}</Status>
                {item.deleted ? (
                  <Status variant="secondary">{t('reconcile.deletedItem')}</Status>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function VirtualOrphanList({ items, selected, onToggle }) {
  const { t } = useTranslation('admin');
  const parentRef = useRef(null);
  const rows = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 52,
    overscan: 8,
  });

  return (
    <div ref={parentRef} className="max-h-[32rem] overflow-y-auto">
      <div className="relative w-full" style={{ height: `${rows.getTotalSize()}px` }}>
        {rows.getVirtualItems().map((row) => {
          const item = items[row.index];
          return (
            <div
              key={item.name}
              ref={rows.measureElement}
              data-index={row.index}
              className="absolute left-0 top-0 flex w-full items-center gap-3 py-2 shadow-[inset_0_-0.5px_var(--line)]"
              style={{ transform: `translateY(${row.start}px)` }}
            >
              <Tick
                label={item.name}
                checked={selected.has(item.name)}
                onChange={() => onToggle(item.name)}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-xs">{item.name}</p>
                {item.key ? (
                  <p className="muted truncate text-[11px]">
                    {t('reconcile.linkedItem', { key: item.key })}
                  </p>
                ) : null}
              </div>
              <Status variant="secondary" className="shrink-0">
                {item.type || 'unknown'}
              </Status>
              <span className="muted shrink-0 text-[11px] tabular-nums">{item.sizeFormatted}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function StorageReconciliationPanel() {
  const { t } = useTranslation(['admin', 'common']);
  const forceNextRefresh = useRef(false);
  const {
    data,
    error,
    loading,
    refresh: runRefresh,
  } = useAsync((signal) => {
    const force = forceNextRefresh.current;
    forceNextRefresh.current = false;
    return api.getAdminReconcile({ signal, force });
  }, []);
  const [selected, setSelected] = useState(() => new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteResult, setDeleteResult] = useState(null);

  const orphanInR2 = useMemo(() => data?.orphanInR2 || [], [data]);
  const missingInR2 = data?.missingInR2 || [];
  const summary = data?.summary;

  const orphanNames = useMemo(() => new Set(orphanInR2.map((o) => o.name)), [orphanInR2]);
  const selectedCount = useMemo(
    () => Array.from(selected).reduce((count, name) => count + Number(orphanNames.has(name)), 0),
    [orphanNames, selected],
  );
  const allSelected = orphanInR2.length > 0 && selectedCount === orphanInR2.length;

  const refresh = useCallback(() => {
    setSelected(new Set());
    forceNextRefresh.current = true;
    runRefresh();
  }, [runRefresh]);

  const toggle = useCallback((name) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }, []);

  const toggleAll = () => {
    setSelected(allSelected ? new Set() : new Set(orphanInR2.map((o) => o.name)));
  };

  const selectedBytes = useMemo(
    () => orphanInR2.filter((o) => selected.has(o.name)).reduce((sum, o) => sum + (o.size || 0), 0),
    [orphanInR2, selected],
  );

  async function handleDelete() {
    if (deleting || loading || !selectedCount) return;
    setDeleting(true);
    try {
      const names = Array.from(selected).filter((name) => orphanNames.has(name));
      const result = await api.deleteAdminOrphanObjects(names);
      setDeleteResult(result);
      refresh();
    } catch (e) {
      setDeleteResult({ error: e.message });
      refresh();
    } finally {
      setDeleting(false);
      setConfirmOpen(false);
    }
  }

  if (loading && !data) {
    return (
      <div className="page page-stack">
        <PageHeader title={t('reconcile.title')} />
        <Progress
          variant="message"
          label={
            <>
              <strong>{t('reconcile.scanning')}</strong>
              {t('reconcile.scanningHint')}
            </>
          }
        />
      </div>
    );
  }

  if (error) {
    return (
      <div className="page py-8">
        <ErrorState
          message={t('reconcile.loadFailed', { message: error.message })}
          onRetry={refresh}
        />
      </div>
    );
  }

  if (data?.status === 'not_applicable') {
    return (
      <div className="page py-8">
        <DataPanel>
          <div className="group-content flex items-center gap-3 p-6 text-[13px]">
            <HardDrive className="muted size-5" /> {t('reconcile.filesystem')}
          </div>
        </DataPanel>
      </div>
    );
  }

  return (
    <div className="page page-stack">
      <PageHeader
        eyebrow={t('common:nav.admin')}
        title={t('reconcile.title')}
        actions={
          <Action size="sm" onClick={refresh} disabled={loading || deleting}>
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />{' '}
            {t('reconcile.rescan')}
          </Action>
        }
      />

      <div className="stat-grid">
        <Metric
          icon={<Database className="size-4" />}
          label={t('reconcile.dbRefs')}
          value={summary?.dbReferences ?? '—'}
          sub={
            summary
              ? t('reconcile.dbRefsSub', {
                  objects: summary.dbExactObjects,
                  prefixes: summary.dbPrefixes,
                })
              : undefined
          }
        />
        <Metric
          icon={<HardDrive className="size-4" />}
          label={t('reconcile.r2Total')}
          value={summary?.r2Objects ?? '—'}
        />
        <Metric
          icon={<AlertCircle className="size-4" />}
          label={t('reconcile.r2Missing')}
          value={summary?.missingInR2 ?? '—'}
          sub={t('reconcile.r2MissingSub')}
          tone={summary?.missingInR2 ? 'warning' : undefined}
        />
        <Metric
          icon={<Trash2 className="size-4" />}
          label={t('reconcile.r2Orphans')}
          value={summary?.orphanInR2 ?? '—'}
          sub={
            summary?.orphanBytesFormatted
              ? t('reconcile.orphanBytes', { size: summary.orphanBytesFormatted })
              : undefined
          }
          tone={summary?.orphanInR2 ? 'warning' : undefined}
        />
      </div>

      {deleteResult && (
        <Notice tone={deleteResult.error ? 'error' : 'success'} className="block">
          <div className="text-[12.5px]">
            {deleteResult.error ? (
              <span>{t('reconcile.deleteFailed', { error: deleteResult.error })}</span>
            ) : (
              <div className="space-y-1">
                <p>
                  {t('reconcile.deletedObjects', { count: deleteResult.deleted.length })}
                  {deleteResult.skipped.length > 0 &&
                    t('reconcile.skippedObjects', { count: deleteResult.skipped.length })}
                </p>
                {deleteResult.skipped.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-[11px]">
                    {deleteResult.skipped.map((s) => (
                      <li key={s.name} className="font-mono">
                        {s.name} — {s.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </Notice>
      )}

      <DataPanel>
        <header className="group-heading">
          <h2 className="group-title">{t('reconcile.missingTitle')}</h2>
          <div className="group-summary">{t('reconcile.missingDesc')}</div>
        </header>
        <div className="group-content">
          {missingInR2.length === 0 ? (
            <Status variant="success">{t('reconcile.noMissing')}</Status>
          ) : (
            <>
              <VirtualMissingList items={missingInR2} />
              <TruncatedNote
                truncated={data?.truncated?.missingInR2}
                listCap={data?.listCap}
                total={summary?.missingInR2}
              />
            </>
          )}
        </div>
      </DataPanel>

      <DataPanel>
        <header className="group-heading">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="group-title">{t('reconcile.orphanTitle')}</h2>
              <div className="group-summary">{t('reconcile.orphanDesc')}</div>
            </div>
            {orphanInR2.length > 0 && (
              <Action
                danger
                size="sm"
                disabled={selectedCount === 0 || loading || deleting}
                onClick={() => setConfirmOpen(true)}
              >
                <Trash2 className="mr-1.5 size-3.5" />{' '}
                {t('reconcile.deleteSelected', { count: selectedCount })}
              </Action>
            )}
          </div>
        </header>
        <div className="group-content">
          {orphanInR2.length === 0 ? (
            <Status variant="success">{t('reconcile.noOrphans')}</Status>
          ) : (
            <>
              <div className="muted mb-2 flex items-center gap-2 pb-2 text-[11px] shadow-[inset_0_-0.5px_var(--line)]">
                <Tick
                  label={t('reconcile.selectPage')}
                  checked={allSelected}
                  onChange={toggleAll}
                />
                <span>{t('reconcile.selectPage')}</span>
              </div>
              <VirtualOrphanList items={orphanInR2} selected={selected} onToggle={toggle} />
              <TruncatedNote
                truncated={data?.truncated?.orphanInR2}
                listCap={data?.listCap}
                total={summary?.orphanInR2}
              />
            </>
          )}
        </div>
      </DataPanel>

      {data?.timestamp && (
        <p className="muted text-center text-[11.5px]">
          {data.cached ? t('reconcile.cached') : t('reconcile.live')} ·{' '}
          {t('reconcile.collectedAt', { time: new Date(data.timestamp).toLocaleString() })}
          {Number.isFinite(data.durationMs)
            ? t('reconcile.duration', { seconds: (data.durationMs / 1000).toFixed(1) })
            : ''}
        </p>
      )}

      <GlassDialog alert open={confirmOpen} onOpenChange={setConfirmOpen}>
        <GlassDialogContent {...overlayGlass}>
          <header>
            <GlassDialogTitle>{t('reconcile.confirmTitle')}</GlassDialogTitle>
            <GlassDialogDescription>
              {t('reconcile.confirmDesc', {
                count: selectedCount,
                mb: (selectedBytes / 1024 / 1024).toFixed(2),
              })}
            </GlassDialogDescription>
          </header>
          <GlassDialogFooter>
            <GlassDialogClose disabled={deleting}>{t('common:cancel')}</GlassDialogClose>
            <GlassDialogClose
              variant="destructive"
              onClick={(e) => {
                e.preventDefault();
                handleDelete();
              }}
              disabled={deleting}
            >
              {deleting ? (
                <Loader2 className="mr-1.5 size-3.5 animate-spin" />
              ) : (
                <Trash2 className="mr-1.5 size-3.5" />
              )}
              {t('reconcile.confirmDelete')}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  );
}
