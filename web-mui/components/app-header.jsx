'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import {
  BarChart3,
  BookMarked,
  CalendarRange,
  ChevronDown,
  Code2,
  Copy,
  Gauge,
  GitBranch,
  HardDrive,
  LibraryBig,
  Menu as MenuIcon,
  Network,
  Newspaper,
  ScrollText,
  Search,
  Shield,
  Trash2,
  Users,
} from 'lucide-react';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Divider from '@mui/material/Divider';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale } from '@/components/locale-context';
import { WalletButton } from '@/components/WalletButton';
import { LanguageSwitcher } from '@/components/language-switcher';
import { ThemeMenu } from '@/components/theme-menu';
import { usePageActions } from '@/components/page-actions';
import { stripLocale } from '@/lib/locales';

function navigationSections(t, canEdit) {
  return [
    { key: 'library', href: '/library', icon: LibraryBig },
    { key: 'journals', href: '/journals', icon: Newspaper },
    { key: 'search', href: '/search', icon: Search },
    {
      key: 'dashboard',
      href: '/dashboard',
      icon: BarChart3,
      children: [
        { label: t('dashboard:nav.overview'), href: '/dashboard', icon: Gauge },
        { label: t('dashboard:nav.journals'), href: '/dashboard/journals', icon: Newspaper },
        {
          label: t('dashboard:nav.timeline'),
          href: '/dashboard/timeline',
          icon: CalendarRange,
        },
        { label: t('dashboard:nav.authors'), href: '/dashboard/authors', icon: Network },
        { label: t('dashboard:nav.merkle'), href: '/dashboard/merkle', icon: GitBranch },
      ],
    },
    {
      key: 'openApi',
      href: '/docs/api',
      icon: BookMarked,
      children: [
        { label: t('docs:nav.api'), href: '/docs/api', icon: Code2 },
        { label: t('docs:nav.agents'), href: '/docs/agents', icon: BookMarked },
      ],
    },
    ...(canEdit
      ? [
          {
            key: 'admin',
            href: '/admin',
            icon: Shield,
            children: [
              { label: t('admin:nav.status'), href: '/admin', icon: Gauge },
              { label: t('admin:nav.accounts'), href: '/admin/accounts', icon: Users },
              { label: t('admin:nav.logs'), href: '/admin/logs', icon: ScrollText },
              { label: t('admin:nav.duplicates'), href: '/admin/duplicates', icon: Copy },
              { label: t('admin:nav.reconcile'), href: '/admin/reconcile', icon: HardDrive },
              { label: t('admin:nav.trash'), href: '/admin/trash', icon: Trash2 },
            ],
          },
        ]
      : []),
  ];
}

function isActive(pathname, href) {
  if (href === '/dashboard') return pathname === href || pathname.startsWith('/dashboard/');
  if (href === '/docs/api') return pathname === '/docs' || pathname.startsWith('/docs/');
  if (href === '/admin') return pathname === href || pathname.startsWith('/admin/');
  return pathname === href || pathname.startsWith(`${href}/`);
}

function DesktopNav({ locale, pathname, sections, translate }) {
  const [openKey, setOpenKey] = useState(null);
  const [anchor, setAnchor] = useState(null);
  const activeSection = sections.find((section) => isActive(pathname, section.href));
  const openSection = sections.find((section) => section.key === openKey);

  const close = () => {
    setOpenKey(null);
    setAnchor(null);
  };

  return (
    <Stack direction="row" spacing={0.25} sx={{ display: { xs: 'none', md: 'flex' }, ml: 2 }}>
      {sections.map((section) => {
        const Icon = section.icon;
        const active = activeSection?.key === section.key;
        if (!section.children) {
          return (
            <Button
              key={section.key}
              component={Link}
              href={`/${locale}${section.href}`}
              color="inherit"
              size="small"
              startIcon={<Icon size={15} strokeWidth={1.8} />}
              sx={{
                px: 1.25,
                minWidth: 0,
                color: active
                  ? 'var(--mui-palette-text-primary)'
                  : 'var(--mui-palette-text-secondary)',
                borderBottom: '2px solid',
                borderColor: active ? 'var(--mui-palette-primary-main)' : 'transparent',
                borderRadius: 0,
                '&:hover': {
                  color: 'var(--mui-palette-text-primary)',
                  backgroundColor: 'transparent',
                },
              }}
            >
              {translate(`nav.${section.key}`)}
            </Button>
          );
        }
        return (
          <Button
            key={section.key}
            color="inherit"
            size="small"
            onClick={(event) => {
              setOpenKey(section.key);
              setAnchor(event.currentTarget);
            }}
            startIcon={<Icon size={15} strokeWidth={1.8} />}
            endIcon={<ChevronDown size={13} strokeWidth={1.8} />}
            sx={{
              px: 1.25,
              minWidth: 0,
              color: active
                ? 'var(--mui-palette-text-primary)'
                : 'var(--mui-palette-text-secondary)',
              borderBottom: '2px solid',
              borderColor: active ? 'var(--mui-palette-primary-main)' : 'transparent',
              borderRadius: 0,
              '&:hover': {
                color: 'var(--mui-palette-text-primary)',
                backgroundColor: 'transparent',
              },
            }}
          >
            {translate(`nav.${section.key}`)}
          </Button>
        );
      })}
      <Menu
        anchorEl={anchor}
        open={Boolean(anchor && openSection)}
        onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { sx: { mt: 1, minWidth: 210, py: 0.5 } } }}
      >
        {(openSection?.children || []).map((child) => {
          const Icon = child.icon;
          return (
            <MenuItem
              key={child.href}
              component={Link}
              href={`/${locale}${child.href}`}
              selected={pathname === child.href}
              onClick={close}
              sx={{ gap: 1.25, fontSize: 13.5 }}
            >
              <Icon size={15} strokeWidth={1.8} color="currentColor" />
              {child.label}
            </MenuItem>
          );
        })}
      </Menu>
    </Stack>
  );
}

export function AppHeader() {
  const { t } = useTranslation(['common', 'dashboard', 'docs', 'admin']);
  const { canEdit } = useAuth();
  const locale = useLocale();
  const pathname = stripLocale(usePathname() || '/');
  const { actions } = usePageActions();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const sections = navigationSections(t, canEdit);

  return (
    <AppBar
      position="sticky"
      elevation={0}
      color="transparent"
      sx={(theme) => ({
        top: 0,
        zIndex: theme.zIndex.appBar,
        color: 'var(--mui-palette-text-primary)',
        borderBottom: '1px solid',
        borderColor: 'var(--mui-palette-divider)',
        backgroundColor:
          'color-mix(in srgb, var(--mui-palette-background-default) 92%, transparent)',
        backdropFilter: 'blur(16px)',
      })}
    >
      <Container maxWidth={false} sx={{ maxWidth: 1320, px: { xs: 2, sm: 3, lg: 4 } }}>
        <Toolbar disableGutters sx={{ minHeight: { xs: 58, md: 68 }, gap: 1 }}>
          <IconButton
            edge="start"
            size="small"
            aria-label={t('primaryNavigation')}
            onClick={() => setDrawerOpen(true)}
            sx={{ display: { md: 'none' }, mr: 0.25 }}
          >
            <MenuIcon size={20} strokeWidth={1.8} />
          </IconButton>

          <Box
            component={Link}
            href={`/${locale}`}
            aria-label={t('brandHome')}
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 1,
              color: 'var(--mui-palette-text-primary)',
              textDecoration: 'none',
              flexShrink: 0,
            }}
          >
            <Box
              sx={{
                width: 30,
                height: 30,
                display: 'grid',
                placeItems: 'center',
                borderRadius: '50%',
                bgcolor: 'var(--mui-palette-primary-main)',
                color: 'var(--mui-palette-primary-contrastText)',
              }}
            >
              <LibraryBig size={17} strokeWidth={1.8} />
            </Box>
            <Typography
              component="span"
              sx={{
                fontFamily: '"Instrument Serif", Georgia, serif',
                fontSize: '2rem',
                lineHeight: 1,
                letterSpacing: '-0.035em',
              }}
            >
              Otero
            </Typography>
          </Box>

          <DesktopNav locale={locale} pathname={pathname} sections={sections} translate={t} />

          <Box sx={{ flex: 1 }} />
          {actions ? (
            <Stack
              direction="row"
              spacing={0.5}
              sx={{ alignItems: 'center', display: { xs: 'none', sm: 'flex' }, mr: 0.25 }}
            >
              {actions}
              <Divider orientation="vertical" flexItem sx={{ mx: 0.5, my: 1.5 }} />
            </Stack>
          ) : null}
          <LanguageSwitcher />
          <ThemeMenu />
          <Box sx={{ ml: 0.25 }}>
            <WalletButton />
          </Box>
        </Toolbar>
      </Container>

      <Drawer
        anchor="left"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        slotProps={{ paper: { sx: { width: 'min(86vw, 340px)' } } }}
      >
        <Box
          component={Link}
          href={`/${locale}`}
          onClick={() => setDrawerOpen(false)}
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1.25,
            px: 2.25,
            py: 2,
            color: 'var(--mui-palette-text-primary)',
            textDecoration: 'none',
          }}
        >
          <Box
            sx={{
              width: 30,
              height: 30,
              display: 'grid',
              placeItems: 'center',
              borderRadius: '50%',
              bgcolor: 'var(--mui-palette-primary-main)',
              color: 'var(--mui-palette-primary-contrastText)',
            }}
          >
            <LibraryBig size={17} strokeWidth={1.8} />
          </Box>
          <Typography
            sx={{
              fontFamily: '"Instrument Serif", Georgia, serif',
              fontSize: '1.8rem',
              lineHeight: 1,
            }}
          >
            Otero
          </Typography>
        </Box>
        <Divider />
        <List dense sx={{ px: 1, py: 1 }}>
          {sections.map((section) => {
            const Icon = section.icon;
            return (
              <Box key={section.key} sx={{ mb: 0.5 }}>
                <ListItemButton
                  component={Link}
                  href={`/${locale}${section.href}`}
                  selected={isActive(pathname, section.href)}
                  onClick={() => setDrawerOpen(false)}
                  sx={{ borderRadius: 1 }}
                >
                  <Icon size={17} strokeWidth={1.8} style={{ marginRight: 12 }} />
                  <ListItemText primary={t(`nav.${section.key}`)} />
                </ListItemButton>
                {section.children
                  ? section.children.map((child) => (
                      <ListItemButton
                        key={child.href}
                        component={Link}
                        href={`/${locale}${child.href}`}
                        selected={pathname === child.href}
                        onClick={() => setDrawerOpen(false)}
                        sx={{ borderRadius: 1, pl: 5.25, py: 0.65 }}
                      >
                        <ListItemText
                          primary={child.label}
                          primaryTypographyProps={{ fontSize: 13 }}
                        />
                      </ListItemButton>
                    ))
                  : null}
              </Box>
            );
          })}
        </List>
      </Drawer>
    </AppBar>
  );
}
