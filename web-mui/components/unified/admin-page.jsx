'use client';

import { EmptyState, Progress } from '@/components/glass/data';
import { Action } from '@/components/glass/actions';
import { ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/contexts/AuthContext';
import { Link } from '@/lib/router';
import { SystemStatusPanel } from '@/components/admin/SystemStatusPanel';
import { AccountsPanel } from '@/components/admin/AccountsPanel';
import { LogsPanel } from '@/components/admin/LogsPanel';
import { DuplicatesPanel } from '@/components/admin/DuplicatesPanel';
import { StorageReconciliationPanel } from '@/components/admin/StorageReconciliationPanel';
import { TrashPanel } from '@/components/admin/TrashPanel';

const ADMIN_ROUTES = {
  '': SystemStatusPanel,
  accounts: AccountsPanel,
  logs: LogsPanel,
  duplicates: DuplicatesPanel,
  reconcile: StorageReconciliationPanel,
  trash: TrashPanel,
};

function Forbidden() {
  const { t } = useTranslation(['admin', 'common']);
  return (
    <div className="page">
      <EmptyState
        className="page-state permission-state"
        icon={ShieldCheck}
        heading="h1"
        title={t('forbidden')}
        action={
          <Action primary asChild>
            <Link to="/library">{t('backToLibrary')}</Link>
          </Action>
        }
      />
    </div>
  );
}

export function AdminPage({ path = [] }) {
  const { t } = useTranslation('common');
  const { canEdit, ready } = useAuth();
  const route = path.join('/');
  const Component = ADMIN_ROUTES[route];

  if (!ready) return <Progress />;
  if (!canEdit) return <Forbidden />;
  if (!Component) {
    return (
      <div className="page">
        <EmptyState
          className="page-state"
          heading="h1"
          code="404"
          title={t('notFound.title')}
          description={t('notFound.body')}
        />
      </div>
    );
  }
  return <Component />;
}
