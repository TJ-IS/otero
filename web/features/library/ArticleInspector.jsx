import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen, ChevronLeft, X } from 'lucide-react';
import { useIsMobile } from '@/hooks/useMediaQuery';
import { Action } from '@/components/glass/actions';
import { InspectorPane } from './BrowserLayout';
import { EmptyState } from '@/components/glass/data';

export function ArticleInspector({ open, onClose, hasResults, children }) {
  const { t } = useTranslation(['library', 'common']);
  const mobile = useIsMobile();
  const previous = useRef(null);
  const bar = useRef(null);
  useEffect(() => {
    if (!open) return;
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
  }, [open, onClose]);
  useEffect(() => {
    const remember = (event) => {
      const row = event.target.closest?.('[data-key]');
      if (row) previous.current = row.querySelector('.record-title') || row.closest('[tabindex]');
    };
    document.addEventListener('click', remember, true);
    return () => document.removeEventListener('click', remember, true);
  }, []);
  useEffect(() => {
    if (open && mobile && !bar.current?.parentElement.contains(document.activeElement))
      bar.current?.querySelector('button')?.focus({ preventScroll: true });
    if (!open && previous.current) {
      previous.current.focus({ preventScroll: true });
      previous.current = null;
    }
  }, [open, mobile]);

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
