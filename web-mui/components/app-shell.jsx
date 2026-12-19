'use client';

import { dockGlass } from '@/components/glass/materials';
import { lazy, Suspense, useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import { PanelLeft, ChevronLeft, Ellipsis, ChevronRight, Settings2, Search } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { Link } from '@/lib/router';
import { stripLocale } from '@/lib/locales';
import { buildNavigation, findCurrentNav } from '@/lib/navigation';
import { usePageActions } from './page-actions';
import { rememberReader, useBrowseHistory } from './browse-history';
import { Action } from './glass/buttons';
import { TintLayer } from './glass/data';
import { ScopeMenu } from './scope-provider';
import { InlineAction } from '@/components/glass/toolbar';
import { GlassLayer } from './liquid-glass/glass-layer';
import {
  GlassPopover,
  GlassPopoverContent,
  GlassPopoverTitle,
  GlassPopoverTrigger,
} from './liquid-glass/glass-popover';
import { toast } from '@ui-sdk/core/toast';
import { WalletButton } from './WalletButton';
import { LanguageSwitcher } from './language-switcher';
import { ThemeMenu } from './theme-menu';

const NavigatorDialog = lazy(() => import('./navigator-dialog'));

function NavigationLink({ current, entry, close }) {
  return (
    <Link
      to={entry.href}
      prefetch={false}
      onClick={close}
      data-glass-host={current ? '' : undefined}
      aria-current={current ? 'page' : undefined}
    >
      {current && <TintLayer selected />}
      <entry.icon aria-hidden size={18} strokeWidth={1.75} />
      {entry.label}
    </Link>
  );
}

function MobileDock({ entries, active, open, onMore }) {
  const { t } = useTranslation('common');
  const current = entries.findIndex((entry) => entry.href === active);
  const moreActive = active && current < 0;
  const selected = open || moreActive ? entries.length : current;
  return (
    <nav className="dock" data-glass-host="" aria-label={t('primaryNavigation')}>
      <GlassLayer material="clear" {...dockGlass} swell={false} pull={false} />
      {selected >= 0 && (
        <span
          className="dock-indicator"
          aria-hidden
          data-glass-host=""
          style={{ translate: `${selected * 100}%` }}
        >
          <TintLayer selected />
        </span>
      )}
      {entries.map((entry, index) => (
        <Link
          key={entry.key}
          className="dock-item"
          to={entry.href}
          prefetch={false}
          aria-current={current === index ? 'page' : undefined}
          data-selected={selected === index || undefined}
        >
          <entry.icon aria-hidden />
          {entry.label}
        </Link>
      ))}
      <InlineAction
        className="dock-item"
        aria-current={moreActive ? 'true' : undefined}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-selected={selected === entries.length || undefined}
        onClick={onMore}
      >
        <Ellipsis aria-hidden />
        {t('nav.more')}
      </InlineAction>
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
              <InlineAction
                className="nav-disclosure"
                aria-expanded={open}
                onClick={() => setExpanded((old) => ({ ...old, [group.key]: !open }))}
              >
                <Icon size={18} strokeWidth={1.75} />
                {group.label}
                <ChevronRight className="disclosure-arrow" size={14} />
              </InlineAction>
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
  const navigate = useNavigate();
  const fullPath = useLocation().pathname || '/';
  const pathname = stripLocale(fullPath);
  const groups = buildNavigation(t, canEdit);
  const current = findCurrentNav(pathname, groups);
  const reader = pathname.startsWith('/items/');
  const author = pathname.startsWith('/authors/');
  const point = history.current.point?.reader === fullPath ? history.current.point : null;
  const active = reader ? '/library' : author ? '/search' : current?.href;
  const [hidden, setHidden] = useState(false);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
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
  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);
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
        <header className="command-bar" data-dashboard={section?.key === 'workspace' || undefined}>
          {reader ? (
            <Action asChild size="sm" className="return">
              <Link
                aria-label={point ? t('back') : t('nav.library')}
                to={point?.href || `/library?item=${encodeURIComponent(pathname.split('/').pop())}`}
                onClick={(event) => {
                  if (!point || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
                    return;
                  event.preventDefault();
                  navigate(-1);
                }}
              >
                <ChevronLeft size={19} />
                {point ? t('back') : t('nav.library')}
              </Link>
            </Action>
          ) : (
            <>
              <Action
                compact
                className="rail-toggle"
                aria-label={t(
                  wide ? (hidden ? 'expandSidebar' : 'collapseSidebar') : 'allSections',
                )}
                aria-expanded={wide ? !hidden : open}
                onClick={toggleNavigation}
              >
                <PanelLeft size={19} />
              </Action>
              <span className="current-section">
                {section?.key === 'workspace'
                  ? current.children?.find((entry) => entry.href === active)?.label || current.label
                  : section?.label || (author ? t('author') : current?.label || 'Otero')}
              </span>
            </>
          )}
          <div ref={setToolbar} className="page-tools" />
          {pathname.startsWith('/admin') && (
            <span className="scope-global">{t('scope.global')}</span>
          )}
          <ScopeMenu />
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
      {(mounted || open) && (
        <Suspense fallback={null}>
          <NavigatorDialog open={open} onOpenChange={setOpen} reader={reader}>
            <Navigation groups={groups} active={active} close={() => setOpen(false)} />
            {preferences}
          </NavigatorDialog>
        </Suspense>
      )}
    </div>
  );
}
