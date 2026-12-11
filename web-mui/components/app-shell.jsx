'use client';

import { usePathname } from 'next/navigation';
import Box from '@mui/material/Box';
import { useTranslation } from 'react-i18next';
import { AppHeader } from '@/components/app-header';
import { AppFooter } from '@/components/app-footer';
import { stripLocale } from '@/lib/locales';

const APP_ROUTES = ['/library', '/search', '/dashboard', '/admin', '/docs', '/items'];

function hasFooter(pathname) {
  if (pathname === '/') return true;
  if (pathname.startsWith('/journals')) return true;
  return !APP_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

export function AppShell({ children }) {
  const { t } = useTranslation('common');
  const pathname = stripLocale(usePathname() || '/');
  return (
    <Box sx={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <Box
        component="a"
        href="#main-content"
        sx={{
          position: 'fixed',
          top: 8,
          left: 8,
          zIndex: 2000,
          px: 1.5,
          py: 1,
          borderRadius: 1,
          bgcolor: 'background.paper',
          color: 'text.primary',
          boxShadow: 3,
          transform: 'translateY(-160%)',
          '&:focus': { transform: 'translateY(0)' },
        }}
      >
        {t('skipToContent')}
      </Box>
      <AppHeader />
      <Box
        component="main"
        id="main-content"
        tabIndex={-1}
        sx={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          outline: 'none',
        }}
      >
        {children}
      </Box>
      {hasFooter(pathname) ? <AppFooter /> : null}
    </Box>
  );
}
