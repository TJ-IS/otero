'use client';

import { OpenApiDocsPage } from '@/components/OpenApiDocsPage';
import { AgentsMdPage } from '@/components/AgentsMdPage';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

export function DocsPage({ path = [] }) {
  const route = path.join('/');
  if (route === 'api' || route === '') return <OpenApiDocsPage />;
  if (route === 'agents') return <AgentsMdPage />;
  return (
    <Box sx={{ p: 6, textAlign: 'center' }}>
      <Typography variant="h2">404</Typography>
    </Box>
  );
}
