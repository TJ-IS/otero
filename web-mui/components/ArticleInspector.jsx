'use client';

import { overlayGlass } from '@/components/glass/materials';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen, ChevronLeft, X } from 'lucide-react';
import { useIsMobile } from '@/hooks/useMediaQuery';
import { Action } from './glass/actions';
import { InspectorPane } from './BrowserLayout';
import { EmptyState } from './glass/data';
import { GlassDialog, GlassDialogContent, GlassDialogTitle } from './liquid-glass/glass-dialog';

export function ArticleInspector({ inline, open, onClose, hasResults, children }) {
  const { t } = useTranslation(['library', 'common']);
  const mobile = useIsMobile();
  const previous = useRef(null);
  const bar = useRef(null);
  useEffect(() => {
    if (!inline || !open) return;
    function onKey(event) {
      if (
        event.defaultPrevented ||
        event.key !== 'Escape' ||
        document.querySelector('[role=dialog], [role=alertdialog], [role=menu], [role=listbox]')
      )
        return;
      onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inline, open, onClose]);
  useEffect(() => {
    if (!inline) return;
    const remember = (event) => {
      const row = event.target.closest?.('[data-key]');
      if (row) previous.current = row.querySelector('.record-title') || row.closest('[tabindex]');
    };
    document.addEventListener('click', remember, true);
    return () => document.removeEventListener('click', remember, true);
  }, [inline]);
  useEffect(() => {
    if (!inline) return;
    if (open && mobile && !bar.current?.parentElement.contains(document.activeElement))
      bar.current?.querySelector('button')?.focus({ preventScroll: true });
    if (!open && previous.current) {
      previous.current.focus({ preventScroll: true });
      previous.current = null;
    }
  }, [inline, open, mobile]);

  if (!inline)
    return (
      <GlassDialog
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
      >
        <GlassDialogContent {...overlayGlass} className="detail-window">
          <header className="inspector-bar">
            <Action compact onClick={onClose} aria-label={t('common:back')}>
              <ChevronLeft />
            </Action>
            <GlassDialogTitle>{t('itemDetail')}</GlassDialogTitle>
          </header>
          <div className="inspector-scroll">{open && children}</div>
        </GlassDialogContent>
      </GlassDialog>
    );

  if (!open)
    return (
      <aside className="inspector" aria-label={t('itemDetail')}>
        {hasResults && <EmptyState icon={BookOpen} title={t('selectItem')} />}
      </aside>
    );

  return (
    <InspectorPane
      label={t('itemDetail')}
      bar={
        <header ref={bar} className="inspector-bar">
          {mobile && <span>{t('itemDetail')}</span>}
          <Action compact aria-label={t(mobile ? 'common:back' : 'common:close')} onClick={onClose}>
            {mobile ? <ChevronLeft /> : <X />}
          </Action>
        </header>
      }
    >
      {children}
    </InspectorPane>
  );
}
