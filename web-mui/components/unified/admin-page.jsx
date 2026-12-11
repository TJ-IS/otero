'use client';

import Link from 'next/link';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/components/locale-context';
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
  const locale = useLocale();
  return (
    <Box sx={{ flex: 1, display: 'grid', placeItems: 'center', px: 3, py: 8 }}>
      <Paper
        variant="outlined"
        sx={{ p: { xs: 3, sm: 5 }, maxWidth: 430, textAlign: 'center', borderRadius: 2 }}
      >
        <ShieldCheck size={38} strokeWidth={1.6} color="var(--mui-palette-primary-main)" />
        <Typography sx={{ mt: 2, fontSize: 15, color: 'text.secondary' }}>
          {t('forbidden')}
        </Typography>
        <Button component={Link} href={`/${locale}/library`} variant="outlined" sx={{ mt: 3 }}>
          {t('backToLibrary')}
        </Button>
      </Paper>
    </Box>
  );
}

export function AdminPage({ path = [] }) {
  const { canEdit, ready } = useAuth();
  const route = path.join('/');
  const Component = ADMIN_ROUTES[route];

  if (!ready) {
    return (
      <Stack sx={{ flex: 1, minHeight: '50vh', alignItems: 'center', justifyContent: 'center' }}>
        <CircularProgress size={26} />
      </Stack>
    );
  }
  if (!canEdit) return <Forbidden />;
  if (!Component) {
    return (
      <Box sx={{ p: 6, textAlign: 'center' }}>
        <Typography variant="h2">404</Typography>
      </Box>
    );
  }
  return <Component />;
}
