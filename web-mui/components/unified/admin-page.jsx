'use client';
import dynamic from 'next/dynamic';

import { EmptyState, Progress } from '@/components/glass/data';
import { Action } from '@/components/glass/actions';
import { ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/contexts/AuthContext';
import { Link } from '@/lib/router';

const SystemStatusPanel = dynamic(
  () => import('@/components/admin/SystemStatusPanel').then((m) => m.SystemStatusPanel),
  { loading: () => <Progress /> },
);
const AccountsPanel = dynamic(
  () => import('@/components/admin/AccountsPanel').then((m) => m.AccountsPanel),
  { loading: () => <Progress /> },
);
const LogsPanel = dynamic(() => import('@/components/admin/LogsPanel').then((m) => m.LogsPanel), {
  loading: () => <Progress />,
});
const DuplicatesPanel = dynamic(
  () => import('@/components/admin/DuplicatesPanel').then((m) => m.DuplicatesPanel),
  { loading: () => <Progress /> },
);
const StorageReconciliationPanel = dynamic(
  () =>
    import('@/components/admin/StorageReconciliationPanel').then(
      (m) => m.StorageReconciliationPanel,
    ),
  { loading: () => <Progress /> },
);
const TrashPanel = dynamic(
  () => import('@/components/admin/TrashPanel').then((m) => m.TrashPanel),
  { loading: () => <Progress /> },
);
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
