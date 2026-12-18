'use client';

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useAuth } from '@/contexts/AuthContext';

const BrowseHistory = createContext(null);

export function BrowseHistoryProvider({ children }) {
  const history = useRef({});
  const pathname = useLocation().pathname;
  const { address, canEdit } = useAuth();
  useEffect(() => {
    const point = history.current.point;
    if (point && pathname !== point.reader && pathname !== point.path) history.current.point = null;
  }, [pathname]);
  useEffect(() => {
    history.current.point = null;
  }, [address, canEdit]);
  return <BrowseHistory.Provider value={history}>{children}</BrowseHistory.Provider>;
}

export function useBrowseHistory() {
  return useContext(BrowseHistory);
}

export function workspaceScroller() {
  return (
    (window.matchMedia('(max-width: 767px)').matches &&
      document.querySelector('.workspace[data-reader="false"] .workspace-body')) ||
    document.scrollingElement
  );
}

function scrollContainer() {
  const scroller = workspaceScroller();
  return (
    document.querySelector('[data-table-scroll]') ||
    document.querySelector('.library-results, .search-body') ||
    (scroller === document.scrollingElement ? null : scroller)
  );
}

export function rememberReader(event, history) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return;
  const link = event.target.closest('a[href]');
  if (!link || link.target === '_blank' || link.origin !== location.origin) return;
  const match = link.pathname.match(/^\/(?:en|zh-CN)\/items\/([^/]+)$/);
  if (!match || !/^\/(?:en|zh-CN)\/(?:library|search|authors\/\d+)$/.test(location.pathname))
    return;
  const container = scrollContainer();
  const top = container?.getBoundingClientRect().top || 0;
  const anchor = Array.from((container || document).querySelectorAll('[data-key]')).find(
    (row) => row.getBoundingClientRect().bottom > top,
  );
  history.current.point = {
    path: location.pathname,
    href: location.pathname + location.search,
    reader: link.pathname,
    key: match[1],
    scroll: container?.scrollTop ?? window.scrollY,
    left: container?.scrollLeft || 0,
    anchor: anchor?.dataset.key,
    offset: anchor ? anchor.getBoundingClientRect().top - top : 0,
    preview: document.querySelector('.article-preview-scroll')?.scrollTop || 0,
    abstractOpen: Boolean(document.querySelector('.abstract-toggle[aria-expanded="true"]')),
    results: container ? history.current.results : null,
    table: container?.hasAttribute('data-table-scroll'),
  };
}

export function useBrowseReturn() {
  const history = useBrowseHistory();
  const [point, setPoint] = useState(() => {
    const saved = history.current.point;
    return saved &&
      typeof window !== 'undefined' &&
      saved.href === location.pathname + location.search
      ? saved
      : null;
  });
  useLayoutEffect(() => {
    if (!point) return;
    history.current.point = null;
    let frame;
    const finish = () => {
      observer.disconnect();
      setPoint(null);
    };
    const restore = () => {
      const container = scrollContainer();
      const root = container || document;
      if (!root.querySelector('[data-key]')) {
        if (root.querySelector('.state')) finish();
        return;
      }
      const row = point.anchor && root.querySelector(`[data-key="${CSS.escape(point.anchor)}"]`);
      const top = container?.getBoundingClientRect().top || 0;
      const delta = row && !point.table ? row.getBoundingClientRect().top - top - point.offset : 0;
      const scrollTop =
        row && !point.table ? (container?.scrollTop ?? window.scrollY) + delta : point.scroll;
      (container || window).scrollTo(point.left, scrollTop);
      const preview = document.querySelector('.article-preview-scroll');
      if (point.preview && preview?.closest('[data-item]')?.dataset.item === point.key) {
        if (preview.querySelector('.article-preview-body .page-progress')) return;
        preview.scrollTop = point.preview;
      }
      if (
        preview ||
        point.path.includes('/authors/') ||
        document.querySelector('.inspector .state')
      )
        finish();
    };
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(restore);
    });
    observer.observe(document.getElementById('main-content'), { childList: true, subtree: true });
    frame = requestAnimationFrame(restore);
    const timeout = setTimeout(finish, 8000);
    return () => {
      observer.disconnect();
      clearTimeout(timeout);
      cancelAnimationFrame(frame);
    };
  }, [point, history]);
  return point;
}
