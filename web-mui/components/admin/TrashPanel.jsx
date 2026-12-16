import { PageButtons } from '@/components/glass/toolbar';
import { overlayGlass } from '@/components/glass/materials';
import {
  DataGrid,
  DataPanel,
  Metric,
  Notice,
  Progress,
  EmptyState,
  ErrorState,
} from '@/components/glass/data';
import { Action } from '@/components/glass/actions';
import {
  GlassDialog,
  GlassDialogContent,
  GlassDialogClose,
  GlassDialogTitle,
  GlassDialogDescription,
  GlassDialogFooter,
} from '@/components/liquid-glass/glass-dialog';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/api/client';
import { Timestamp } from './RecordFields';
import { PageHeader } from '@/components/PageHeader';

const PAGE_SIZE = 50;

export function TrashPanel() {
  const { t } = useTranslation(['admin', 'common']);
  const [page, setPage] = useState(1);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [purging, setPurging] = useState(false);
  const [actionResult, setActionResult] = useState(null);
  const [actionError, setActionError] = useState(null);
  const { data, error, loading, refresh } = useAsync(
    (signal) => api.getAdminTrash({ signal, page, pageSize: PAGE_SIZE }),
    [page],
  );

  const items = data?.items || [];
  const total = data?.total || 0;
  useEffect(() => {
    if (data && !loading && !error && page > Math.max(1, Math.ceil(total / PAGE_SIZE)))
      setPage(Math.max(1, Math.ceil(total / PAGE_SIZE)));
  }, [data, loading, error, page, total]);
  const childItems = data?.childItems || 0;

  async function handleEmptyTrash() {
    if (purging || loading || !total) return;
    setActionResult(null);
    setPurging(true);
    setActionError(null);
    try {
      const result = await api.emptyAdminTrash();
      setActionResult(result);
      if (page === 1) refresh();
      else setPage(1);
    } catch (err) {
      setActionError(err);
      refresh();
    } finally {
      setPurging(false);
      setConfirmOpen(false);
    }
  }

  if (loading && !data)
    return (
      <div className="page page-stack">
        <PageHeader title={t('trash.title')} description={t('trash.desc')} />
        <Progress />
      </div>
    );
  if (error)
    return (
      <div className="page page-stack">
        <PageHeader title={t('trash.title')} />
        <ErrorState message={error.message} onRetry={refresh} />
      </div>
    );

  return (
    <div className="page page-stack">
      <PageHeader
        eyebrow={t('common:nav.admin')}
        title={t('trash.title')}
        description={t('trash.desc')}
        actions={
          <Action
            danger
            size="sm"
            onClick={() => setConfirmOpen(true)}
            disabled={total === 0 || purging || loading}
          >
            {purging ? t('trash.emptying') : t('trash.emptyTrash')}
          </Action>
        }
      />

      <section className="stat-grid timeline-stats">
        <Metric label={t('trash.pendingItems')} value={total} />
        <Metric label={t('trash.childItems')} value={childItems} />
        <Metric label={t('trash.estRecords')} value={total + childItems} />
      </section>

      {actionResult && (
        <Notice tone="success">
          {t('trash.purged', {
            items: actionResult.deletedItems,
            creators: actionResult.orphanCreators,
            values: actionResult.orphanValues,
          })}
        </Notice>
      )}

      {actionError && (
        <ErrorState
          className="items-start py-6 text-left"
          message={t('trash.actionFailed', { message: actionError.message })}
        />
      )}

      <DataPanel aria-busy={loading}>
        <div className="panel-header">
          <div className="panel-copy">
            <h2 className="panel-title">{t('trash.deletedList')}</h2>
            <p className="panel-description">{t('trash.deletedListDesc')}</p>
          </div>
          {loading && data ? <span className="muted small">{t('trash.refreshing')}</span> : null}
        </div>

        {items.length === 0 ? (
          <EmptyState title={t('trash.emptyTitle')} description={t('trash.emptyDesc')} />
        ) : (
          <DataGrid className="property-rows min-w-[760px]">
            <thead>
              <tr>
                <th>{t('trash.colTitle')}</th>
                <th>{t('trash.colType')}</th>
                <th className="text-right">{t('trash.colChildren')}</th>
                <th>{t('trash.colTime')}</th>
                <th>Key</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td data-label={t('trash.colTitle')} className="max-w-md font-medium">
                    <span title={item.title} className="line-clamp-3 font-medium">
                      {item.title}
                    </span>
                  </td>
                  <td data-label={t('trash.colType')} className="muted whitespace-nowrap">
                    {t(`item:type.${item.itemType}`, { defaultValue: item.itemType }) ||
                      item.itemType}
                  </td>
                  <td
                    data-label={t('trash.colChildren')}
                    className="text-right font-mono text-[11.5px] tabular-nums"
                  >
                    {item.childCount}
                  </td>
                  <td
                    data-label={t('trash.colTime')}
                    className="muted whitespace-nowrap text-[11.5px]"
                  >
                    <Timestamp value={item.deletedAt} />
                  </td>
                  <td data-label="Key" className="muted font-mono text-[11.5px]">
                    {item.key}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataGrid>
        )}

        {data && data.totalPages > 1 ? (
          <div className="panel-footer">
            <p>{t('trash.pageOf', { page: data.page, total: data.totalPages })}</p>
            <PageButtons
              label={t('trash.pageOf', { page: data.page, total: data.totalPages })}
              page={page}
              totalPages={data.totalPages}
              loading={loading}
              onChange={setPage}
            />
          </div>
        ) : null}
      </DataPanel>

      <GlassDialog alert open={confirmOpen} onOpenChange={setConfirmOpen}>
        <GlassDialogContent {...overlayGlass}>
          <header>
            <GlassDialogTitle>{t('trash.confirmTitle')}</GlassDialogTitle>
            <GlassDialogDescription className="space-y-2">
              <span className="block">
                {t('trash.confirmDesc', { items: total, children: childItems })}
              </span>
              <span className="block">{t('trash.confirmNote')}</span>
            </GlassDialogDescription>
          </header>
          <GlassDialogFooter>
            <GlassDialogClose disabled={purging}>{t('common:cancel')}</GlassDialogClose>
            <GlassDialogClose
              variant="destructive"
              disabled={purging}
              onClick={(event) => {
                event.preventDefault();
                handleEmptyTrash();
              }}
            >
              {purging
                ? t('trash.purgingHard')
                : t('trash.purgeRecords', { count: total + childItems })}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  );
}
