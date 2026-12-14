import { DataGrid, DataPanel, EmptyState, ErrorState, Status } from '@/components/glass/data';
import { Action, GlassInput } from '@/components/glass/actions';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { toast } from '@/components/liquid-glass/glass-toast';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/api/client';
import { AccountAddress, Timestamp } from './RecordFields';
import { PageHeader } from '@/components/PageHeader';

const PAGE_SIZE = 50;

export function AccountsPanel() {
  const { t } = useTranslation(['admin', 'common']);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [draftQ, setDraftQ] = useState('');
  const { data, error, loading, refresh } = useAsync(
    () => api.getAdminAccounts({ page, pageSize: PAGE_SIZE, q }),
    [page, q],
  );

  const accounts = data?.accounts || [];
  const total = data?.total || 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  async function changeRole(address, role) {
    try {
      await api.patchAdminAccount(address, role);
      toast.success(t('accounts.roleUpdated'));
      refresh();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className="page page-stack">
      <PageHeader
        eyebrow={t('common:nav.admin')}
        title={t('accounts.title')}
        description={t('accounts.desc')}
      />

      <form
        className="form-bar"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setQ(draftQ.trim());
        }}
      >
        <GlassInput
          clearable={false}
          value={draftQ}
          onValueChange={(nextValue) => setDraftQ(nextValue)}
          placeholder={t('accounts.searchPh')}
          aria-label={t('accounts.searchPh')}
          type="search"
        />
        <Action type="submit" primary size="sm">
          {t('common:nav.search')}
        </Action>
        {(q || draftQ) && (
          <Action
            type="button"
            size="sm"
            onClick={() => {
              setQ('');
              setDraftQ('');
              setPage(1);
            }}
          >
            {t('common:reset')}
          </Action>
        )}
      </form>

      {error ? (
        <ErrorState
          message={t('accounts.loadFailed', { message: error.message })}
          onRetry={refresh}
        />
      ) : null}

      {!error && (
        <DataPanel className="records-panel" loading={loading && !data}>
          {accounts.length === 0 ? (
            <EmptyState title={t('accounts.emptyTitle')} description={t('accounts.emptyDesc')} />
          ) : (
            <DataGrid className="property-rows">
              <thead>
                <tr>
                  <th>{t('accounts.colAddress')}</th>
                  <th>{t('accounts.colRole')}</th>
                  <th>{t('accounts.colCreated')}</th>
                  <th>{t('accounts.colLogin')}</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((account) => (
                  <tr key={account.accountID}>
                    <td data-label={t('accounts.colAddress')}>
                      <AccountAddress address={account.address} />
                      {account.bootstrap ? (
                        <Status className="ml-2">{t('accounts.bootstrap')}</Status>
                      ) : null}
                    </td>
                    <td data-label={t('accounts.colRole')}>
                      <GlassSelect
                        className="picker"
                        label={t('accounts.colRole')}
                        options={[
                          { value: 'user', label: t('accounts.roleUser') },
                          { value: 'admin', label: t('accounts.roleAdmin') },
                        ]}
                        value={account.role}
                        disabled={account.bootstrap}
                        onValueChange={(role) => changeRole(account.address, role)}
                      />
                    </td>
                    <td
                      data-label={t('accounts.colCreated')}
                      className="muted whitespace-nowrap text-[11.5px]"
                    >
                      <Timestamp value={account.createdAt} />
                    </td>
                    <td
                      data-label={t('accounts.colLogin')}
                      className="muted whitespace-nowrap text-[11.5px]"
                    >
                      <Timestamp value={account.lastLoginAt} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataGrid>
          )}
          {totalPages > 1 ? (
            <div className="panel-footer">
              <p>{t('accounts.pageOf', { page, total: totalPages })}</p>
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
