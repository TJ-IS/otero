'use client';

import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeProvider } from 'next-themes';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import { AuthProvider } from '@/contexts/AuthContext';
import { WorkbenchTheme } from '@/components/WorkbenchTheme';
import { Toaster } from '@/components/ui/sonner';
import { api } from '@/api/client';
import { AdminLayout } from '@/components/AdminLayout';
import { AgentsMdPage } from '@/components/AgentsMdPage';
import { AuthorGraph } from '@/components/AuthorGraph';
import { AuthorPage } from '@/components/AuthorPage';
import { DashboardLayout } from '@/components/DashboardLayout';
import { DashboardAuthorStats } from '@/components/dashboard/DashboardAuthorStats';
import { DashboardJournals } from '@/components/dashboard/DashboardJournals';
import { DashboardOverview } from '@/components/dashboard/DashboardOverview';
import { DashboardTimeline } from '@/components/dashboard/DashboardTimeline';
import { DocsLayout } from '@/components/DocsLayout';
import { ItemPage } from '@/components/ItemPage';
import { JournalsPage } from '@/components/JournalsPage';
import { LibraryView } from '@/components/LibraryView';
import { MerkleTreeView } from '@/components/MerkleTreeView';
import { OpenApiDocsPage } from '@/components/OpenApiDocsPage';
import { SearchPage } from '@/components/SearchPage';
import { AccountsPanel } from '@/components/admin/AccountsPanel';
import { DuplicatesPanel } from '@/components/admin/DuplicatesPanel';
import { LogsPanel } from '@/components/admin/LogsPanel';
import { StorageReconciliationPanel } from '@/components/admin/StorageReconciliationPanel';
import { SystemStatusPanel } from '@/components/admin/SystemStatusPanel';
import { TrashPanel } from '@/components/admin/TrashPanel';
import './workbench-i18n';

function ActivityBeacon() {
  const location = useLocation();
  useEffect(() => {
    const path = `${location.pathname}${location.search || ''}`;
    api.logClientActivity({ path }).catch(() => null);
  }, [location.pathname, location.search]);
  return null;
}

function NotFound() {
  return (
    <Box sx={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', p: 4 }}>
      <div>
        <h1>Workbench page not found</h1>
        <a href="/workbench/library">Back to library</a>
      </div>
    </Box>
  );
}

function Loading() {
  return (
    <Box
      sx={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        backgroundColor: '#f6f5ee',
      }}
      role="status"
      aria-label="Loading workbench"
    >
      <CircularProgress size={28} />
    </Box>
  );
}

function RoutesTree() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/library" replace />} />
      <Route path="/library" element={<LibraryView />} />
      <Route path="/journals" element={<JournalsPage />} />
      <Route path="/search" element={<SearchPage />} />
      <Route path="/items/:key" element={<ItemPage />} />
      <Route path="/authors/:id" element={<AuthorPage />} />
      <Route path="/docs" element={<DocsLayout />}>
        <Route index element={<Navigate to="api" replace />} />
        <Route path="api" element={<OpenApiDocsPage />} />
        <Route path="agents" element={<AgentsMdPage />} />
      </Route>
      <Route path="/dashboard" element={<DashboardLayout />}>
        <Route index element={<DashboardOverview />} />
        <Route path="journals" element={<DashboardJournals />} />
        <Route path="timeline" element={<DashboardTimeline />} />
        <Route path="authors" element={<AuthorGraph />} />
        <Route path="authors/stats" element={<DashboardAuthorStats />} />
        <Route path="merkle" element={<MerkleTreeView />} />
      </Route>
      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<SystemStatusPanel />} />
        <Route path="duplicates" element={<DuplicatesPanel />} />
        <Route path="reconcile" element={<StorageReconciliationPanel />} />
        <Route path="trash" element={<TrashPanel />} />
        <Route path="accounts" element={<AccountsPanel />} />
        <Route path="logs" element={<LogsPanel />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

export function WorkbenchRoot() {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.oteroWorkbench = '';
    setMounted(true);
    return () => {
      delete document.documentElement.dataset.oteroWorkbench;
    };
  }, []);

  if (!mounted) return <Loading />;

  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <AuthProvider>
        <BrowserRouter basename="/workbench">
          <WorkbenchTheme>
            <div className="otero-workbench">
              <ActivityBeacon />
              <RoutesTree />
              <Toaster richColors position="bottom-right" />
            </div>
          </WorkbenchTheme>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
