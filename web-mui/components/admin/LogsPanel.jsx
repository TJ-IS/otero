import { DataGrid, DataPanel, EmptyState, ErrorState } from '@/components/glass/data';
import { Action, GlassInput } from '@/components/glass/actions';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/api/client';
import { AccountAddress, Timestamp } from './RecordFields';
import { PageHeader } from '@/components/PageHeader';

const PAGE_SIZE = 50;

export function LogsPanel() {
  const { t } = useTranslation(['admin', 'common']);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ address: '', action: '', path: '' });
  const [draft, setDraft] = useState({ address: '', action: '', path: '' });
  const { data, error, loading, refresh } = useAsync(
    () => api.getAdminLogs({ page, pageSize: PAGE_SIZE, ...filters }),
    [page, filters],
  );

  const logs = data?.logs || [];
  const total = data?.total || 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="page page-stack">
      <PageHeader
        eyebrow={t('common:nav.admin')}
        title={t('logs.title')}
        description={t('logs.desc')}
        actions={
          <Action size="sm" onClick={refresh} disabled={loading}>
            {t('status.refresh')}
          </Action>
        }
      />

      <form
        className="form-bar"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setFilters({
            address: draft.address.trim(),
            action: draft.action.trim(),
            path: draft.path.trim(),
          });
        }}
      >
        <GlassInput
          clearable={false}
          value={draft.address}
          onValueChange={(nextValue) => setDraft((d) => ({ ...d, address: nextValue }))}
          placeholder={t('logs.phAddress')}
          aria-label={t('logs.phAddress')}
        />
        <GlassInput
          clearable={false}
          value={draft.action}
          onValueChange={(nextValue) => setDraft((d) => ({ ...d, action: nextValue }))}
          placeholder={t('logs.phAction')}
          aria-label={t('logs.phAction')}
        />
        <GlassInput
          clearable={false}
          value={draft.path}
          onValueChange={(nextValue) => setDraft((d) => ({ ...d, path: nextValue }))}
          placeholder={t('logs.phPath')}
          aria-label={t('logs.phPath')}
        />
        <Action type="submit" primary size="sm">
          {t('common:nav.search')}
        </Action>
        {(Object.values(filters).some(Boolean) || Object.values(draft).some(Boolean)) && (
          <Action
            type="button"
            size="sm"
            onClick={() => {
              const empty = { address: '', action: '', path: '' };
              setFilters(empty);
              setDraft(empty);
              setPage(1);
            }}
          >
            {t('common:reset')}
          </Action>
        )}
      </form>

      {error ? (
        <ErrorState message={t('logs.loadFailed', { message: error.message })} onRetry={refresh} />
      ) : null}

      {!error && (
        <DataPanel className="records-panel" loading={loading && !data}>
          {logs.length === 0 ? (
            <EmptyState title={t('logs.emptyTitle')} description={t('logs.emptyDesc')} />
          ) : (
            <DataGrid className="property-rows">
              <thead>
                <tr>
                  <th>{t('logs.colTime')}</th>
                  <th>{t('logs.colAction')}</th>
                  <th>{t('logs.colWho')}</th>
                  <th>{t('logs.colPath')}</th>
                  <th>{t('logs.colStatus')}</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.logID}>
                    <td
                      data-label={t('logs.colTime')}
                      className="muted whitespace-nowrap text-[11.5px]"
                    >
                      <Timestamp value={log.createdAt} />
                    </td>
                    <td data-label={t('logs.colAction')} className="font-mono text-[11.5px]">
                      {log.action}
                    </td>
                    <td
                      data-label={t('logs.colWho')}
                      className="max-w-[220px] truncate font-mono text-[11.5px]"
                      title={log.address || ''}
                    >
                      {log.address ? <AccountAddress address={log.address} /> : t('logs.guest')}
                    </td>
                    <td
                      data-label={t('logs.colPath')}
                      className="max-w-[320px] truncate font-mono text-[11.5px]"
                      title={`${log.method || ''} ${log.path || ''}`}
                    >
                      {log.method} {log.path}
                    </td>
                    <td
                      data-label={t('logs.colStatus')}
                      className="font-mono text-[11.5px] tabular-nums"
                    >
                      <span data-tone={log.statusCode >= 400 ? 'error' : undefined}>
                        {log.statusCode ?? '—'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataGrid>
          )}
          {totalPages > 1 ? (
            <div className="panel-footer">
              <p>{t('logs.pageOf', { page, total: totalPages })}</p>
              <div className="pagination">
                <Action
                  size="sm"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => p - 1)}
                >
                  {t('common:prevPage')}
                </Action>
                <Action
                  size="sm"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((p) => p + 1)}
                >
                  {t('common:nextPage')}
                </Action>
              </div>
            </div>
          ) : null}
        </DataPanel>
      )}
    </div>
  );
}
