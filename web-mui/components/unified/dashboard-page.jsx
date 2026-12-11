'use client';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { DashboardOverview } from '@/components/dashboard/DashboardOverview';
import { DashboardJournals } from '@/components/dashboard/DashboardJournals';
import { DashboardTimeline } from '@/components/dashboard/DashboardTimeline';
import { DashboardAuthorStats } from '@/components/dashboard/DashboardAuthorStats';
import { AuthorGraph } from '@/components/AuthorGraph';
import { MerkleTreeView } from '@/components/MerkleTreeView';

const DASHBOARD_ROUTES = {
  '': DashboardOverview,
  journals: DashboardJournals,
  timeline: DashboardTimeline,
  authors: AuthorGraph,
  'authors/stats': DashboardAuthorStats,
  merkle: MerkleTreeView,
};

export function DashboardPage({ path = [] }) {
  const route = path.join('/');
  const Component = DASHBOARD_ROUTES[route];
  if (Component) return <Component />;

  return (
    <Stack sx={{ flex: 1, alignItems: 'center', justifyContent: 'center', p: 4 }}>
      <Box sx={{ textAlign: 'center', maxWidth: 420 }}>
        <Typography variant="h2" component="h1" gutterBottom>
          404
        </Typography>
        <Typography color="text.secondary">This dashboard view does not exist.</Typography>
      </Box>
    </Stack>
  );
}
