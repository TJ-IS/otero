'use client';

import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { usePathname, useRouter } from 'next/navigation';
import { PanelLeft, ChevronLeft, Ellipsis, ChevronRight, Settings2, Search } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { Link } from '@/lib/router';
import { stripLocale } from '@/lib/locales';
import { buildNavigation, findCurrentNav } from '@/lib/navigation';
import { usePageActions } from './page-actions';
import { rememberReader, useBrowseHistory } from './browse-history';
import { Action } from './glass/actions';
import { TintLayer } from './glass/data';
import { GlassButtonGroupItem } from './liquid-glass/glass-button-group';
import { GlassLayer } from './liquid-glass/glass-layer';
import {
  GlassDialog,
  GlassDialogContent,
  GlassDialogTitle,
  GlassDialogClose,
} from './liquid-glass/glass-dialog';
import {
  GlassPopover,
  GlassPopoverContent,
  GlassPopoverTitle,
  GlassPopoverTrigger,
} from './liquid-glass/glass-popover';
import { toast } from './liquid-glass/glass-toast';
import { WalletButton } from './WalletButton';
import { LanguageSwitcher } from './language-switcher';
import { ThemeMenu } from './theme-menu';

function NavigationLink({ current, entry, close }) {
  return (
    <Link
      to={entry.href}
      prefetch={false}
      onClick={close}
      data-glass-host={current ? '' : undefined}
      aria-current={current ? 'page' : undefined}
    >
      {current && <TintLayer />}
      <entry.icon aria-hidden size={18} strokeWidth={1.75} />
      {entry.label}
    </Link>
  );
}

const dockOptics = {
  saturation: 1.6,
  refraction: 0.85,
  light: 0.8,
  outlineAlpha: 0.09,
  shadow: 0.92,
  shadowOffset: 0.48,
  shadowSoftness: 1.65,
  dark: { tintColor: '#27272a', tint: 0.8, borderColor: '#ffffff', borderAlpha: 0.2 },
};

function MobileDock({ entries, active, open, onMore }) {
  const { t } = useTranslation('common');
  const current = entries.findIndex((entry) => entry.href === active);
  const moreActive = active && current < 0;
  const selected = open || moreActive ? entries.length : current;
  return (
    <nav className="dock" data-glass-host="" aria-label={t('primaryNavigation')}>
      <GlassLayer
        material="clear"
        tint={0.7}
        blur={14}
        optics={dockOptics}
        swell={false}
        pull={false}
      />
      {selected >= 0 && (
        <span
          className="dock-indicator"
          aria-hidden
          data-glass-host=""
          style={{ translate: `${selected * 100}%` }}
        >
          <TintLayer />
        </span>
      )}
      {entries.map((entry, index) => (
        <GlassButtonGroupItem key={entry.key} asChild className="dock-item">
          <Link
            to={entry.href}
            prefetch={false}
            aria-current={current === index ? 'page' : undefined}
            data-selected={selected === index || undefined}
          >
            <entry.icon aria-hidden />
            {entry.label}
          </Link>
        </GlassButtonGroupItem>
      ))}
      <GlassButtonGroupItem
        className="dock-item"
        aria-current={moreActive ? 'true' : undefined}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-selected={selected === entries.length || undefined}
        onClick={onMore}
      >
        <Ellipsis aria-hidden />
        {t('nav.more')}
      </GlassButtonGroupItem>
    </nav>
  );
}

function Navigation({ groups, active, close }) {
  const { t } = useTranslation('common');
  const [expanded, setExpanded] = useState({});
  return (
    <nav className="navigation" aria-label={t('primaryNavigation')}>
      {groups.map((group) => {
        const entries = group.items.flatMap((entry) => entry.children || [entry]);
        const selected = entries.some((entry) => entry.href === active);
        const open = group.key === 'browse' || (expanded[group.key] ?? selected);
        const Icon = group.items[0].icon;
        return (
          <section key={group.key}>
            {group.key !== 'browse' && (
              <GlassButtonGroupItem
                className="nav-disclosure"
                data-inline-action=""
                aria-expanded={open}
                onClick={() => setExpanded((old) => ({ ...old, [group.key]: !open }))}
              >
                <Icon size={18} strokeWidth={1.75} />
                {group.label}
                <ChevronRight className="disclosure-arrow" size={14} />
              </GlassButtonGroupItem>
            )}
            {open &&
              entries.map((entry) => (
                <NavigationLink
                  key={entry.href}
                  current={active === entry.href}
                  entry={entry}
                  close={close}
                />
              ))}
          </section>
        );
      })}
    </nav>
  );
}

function Preferences({ dirty, canEdit }) {
  const { t } = useTranslation('common');
  return (
    <div className="preferences" data-editor={canEdit || undefined}>
      <div className="preference-actions">
        <span>{t('appearance')}</span>
        <ThemeMenu />
        <LanguageSwitcher locked={dirty} />
      </div>
      <WalletButton locked={dirty} />
    </div>
  );
}

export function AppShell({ children }) {
  const { t } = useTranslation(['common', 'dashboard', 'docs', 'admin']);
  const { canEdit } = useAuth();
  const { setToolbar, dirty } = usePageActions();
  const history = useBrowseHistory();
  const router = useRouter();
  const fullPath = usePathname() || '/';
  const pathname = stripLocale(fullPath);
  const groups = buildNavigation(t, canEdit);
  const current = findCurrentNav(pathname, groups);
  const reader = pathname.startsWith('/items/');
  const author = pathname.startsWith('/authors/');
  const point = history.current.point?.reader === fullPath ? history.current.point : null;
  const active = reader ? '/library' : author ? '/search' : current?.href;
  const [hidden, setHidden] = useState(false);
  const [open, setOpen] = useState(false);
  const wide = useMediaQuery('(min-width: 1200px)');
  const section = groups
    .slice(1)
    .find((group) =>
      group.items.some((parent) => parent.children?.some((entry) => entry.href === active)),
    );
  function toggleNavigation() {
    if (!reader && wide) {
      setHidden(!hidden);
      try {
        localStorage.setItem('otero:sidebar', hidden ? 'open' : 'closed');
      } catch {}
    } else setOpen((value) => !value);
  }
  useEffect(() => {
    try {
      setHidden(localStorage.getItem('otero:sidebar') === 'closed');
    } catch {}
  }, []);
  useEffect(() => {
    function shortcut(event) {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === 'b' &&
        !event.target.closest('input,textarea,[contenteditable]')
      ) {
        event.preventDefault();
        toggleNavigation();
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  });
  useEffect(() => setOpen(false), [pathname]);
  function handleNavigation(event) {
    if (!dirty) return rememberReader(event, history);
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a[href]');
    if (!link || link.target === '_blank' || link.getAttribute('href').startsWith('#')) return;
    event.preventDefault();
    event.stopPropagation();
    toast.info(t('unsavedChangesToast'), { description: t('unsavedSwitchToastDesc') });
  }
  const preferences = <Preferences dirty={dirty} canEdit={canEdit} />;
  return (
    <div
      className="workspace"
      data-collapsed={hidden}
      data-reader={reader}
      onClickCapture={handleNavigation}
    >
      <a className="skip" href="#main-content">
        {t('skipToContent')}
      </a>
      <aside className="rail" inert={reader || hidden}>
        <Link className="identity" to="/library" aria-label={t('brandHome')}>
          Otero
        </Link>
        <Navigation key={pathname} groups={groups} active={active} />
        {preferences}
      </aside>
      <div className="workspace-body">
        <header className="command-bar">
          {reader ? (
            <Link
              className="return"
              to={point?.href || `/library?item=${encodeURIComponent(pathname.split('/').pop())}`}
              onClick={(event) => {
                if (!point || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
                  return;
                event.preventDefault();
                router.back();
              }}
            >
              <ChevronLeft size={19} />
              {point ? t('back') : t('nav.library')}
            </Link>
          ) : (
            <>
              <GlassButtonGroupItem
                data-inline-action=""
                className="rail-toggle"
                aria-label={t(
                  wide ? (hidden ? 'expandSidebar' : 'collapseSidebar') : 'allSections',
                )}
                aria-expanded={wide ? !hidden : open}
                onClick={toggleNavigation}
              >
                <PanelLeft size={19} />
              </GlassButtonGroupItem>
              <span className="current-section">
                {section?.label || (author ? t('author') : current?.label || 'Otero')}
              </span>
            </>
          )}
          <div ref={setToolbar} className="page-tools" />
          {!reader && !['/search', '/library'].includes(pathname) && (
            <Action compact asChild className="quick-search">
              <Link aria-label={t('nav.search')} to="/search">
                <Search />
              </Link>
            </Action>
          )}
          <GlassPopover tempo="quick">
            <GlassPopoverTrigger className="settings-trigger" aria-label={t('preferences')}>
              <Settings2 />
            </GlassPopoverTrigger>
            <GlassPopoverContent align="end" over="edge" sideOffset={8}>
              <GlassPopoverTitle>{t('preferences')}</GlassPopoverTitle>
              {preferences}
            </GlassPopoverContent>
          </GlassPopover>
        </header>
        <main id="main-content" tabIndex={-1}>
          {children}
        </main>
      </div>
      {!reader && (
        <MobileDock
          entries={groups[0].items}
          active={active}
          open={open}
          onMore={() => setOpen(true)}
        />
      )}
      <GlassDialog open={open} onOpenChange={setOpen}>
        <GlassDialogContent className="navigator" data-more={!reader} tint={0.96}>
          <header>
            <GlassDialogTitle>{t('allSections')}</GlassDialogTitle>
            <GlassDialogClose>{t('close')}</GlassDialogClose>
          </header>
          <Navigation groups={groups} active={active} close={() => setOpen(false)} />
          {preferences}
        </GlassDialogContent>
      </GlassDialog>
    </div>
  );
}
