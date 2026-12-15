import { InlineAction } from '@/components/glass/toolbar';
import { TintLayer } from '@/components/glass/data';
import { PageActions } from './page-actions';
import { OptionsMenu } from './glass/actions';
import { ListTree } from 'lucide-react';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

function outlineLabel(text) {
  return String(text || '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// MinerU reports almost every section as level 2, so the heading's own numbering
// ("4.2. Impulse-Response Functions") is the only reliable depth signal.
function outlineDepth(item, label) {
  const numbered = label.match(/^(\d+(?:\.\d+)*)\./);
  if (numbered) return Math.min(numbered[1].split('.').length, 3);
  return Math.max(Math.min(Number(item.level) || 1, 3), 1);
}

export const ReaderToc = memo(function ReaderToc({ chatOpen, outline = [] }) {
  const { t } = useTranslation('item');
  const compact = useMediaQuery(chatOpen ? '(max-width: 1439px)' : '(max-width: 1099px)');
  const [activeId, setActiveId] = useState(null);
  const listRef = useRef(null);
  const selected = useRef(null);

  const items = useMemo(
    () =>
      outline.map((o, index) => {
        const label = outlineLabel(o.text);
        return {
          ...o,
          id: o.id ?? index,
          label,
          depth: outlineDepth(o, label),
        };
      }),
    [outline],
  );

  function selectSection(item) {
    if (!item.target.isConnected) return;
    selected.current = item;
    setActiveId(item.id);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    item.target.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
  }

  useEffect(() => {
    if (items.length === 0) return;
    const margin = parseFloat(getComputedStyle(items[0].target).scrollMarginTop);
    let frame;
    const resolveActive = () => {
      frame = null;
      const atEnd =
        window.scrollY > 0 &&
        window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1;
      if (atEnd) {
        const chosen = selected.current;
        const clamped = chosen?.target.getBoundingClientRect().top >= margin - 1;
        setActiveId(clamped ? chosen.id : items.at(-1).id);
        return;
      }
      const current = items.findLast(
        (item) => item.target.getBoundingClientRect().top <= margin + 1,
      );
      setActiveId(current?.id ?? null);
    };

    const schedule = () => {
      if (frame == null) frame = requestAnimationFrame(resolveActive);
    };
    const release = () => {
      selected.current = null;
    };
    const observer = new ResizeObserver(() => {
      const target = selected.current?.target;
      if (target?.isConnected) target.scrollIntoView({ block: 'start', behavior: 'instant' });
      schedule();
    });
    observer.observe(items[0].target.closest('.item-main'));
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    const inputEvents = ['wheel', 'pointerdown', 'keydown'];
    for (const event of inputEvents) window.addEventListener(event, release, { passive: true });

    return () => {
      release();
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      for (const event of inputEvents) window.removeEventListener(event, release);
    };
  }, [items]);

  // Keep the highlighted entry reachable: on a long outline it would otherwise
  // sit outside the panel's scrolled viewport.
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const el =
      activeId == null
        ? null
        : list.querySelector(`[data-toc-id="${CSS.escape(String(activeId))}"]`);
    if (el) {
      const { offsetTop, offsetHeight } = el;
      if (
        offsetTop < list.scrollTop ||
        offsetTop + offsetHeight > list.scrollTop + list.clientHeight
      ) {
        list.scrollTop = Math.max(0, offsetTop - (list.clientHeight - offsetHeight) / 2);
      }
    }
  }, [activeId, items.length, compact]);

  if (items.length === 0) return null;
  if (compact)
    return (
      <PageActions>
        <OptionsMenu
          className="toc-menu"
          icon={<ListTree size={17} />}
          label={t('page.toc')}
          items={items.map((item) => ({
            label: item.label,
            checked: item.id === activeId,
            onSelect: () => selectSection(item),
          }))}
        />
      </PageActions>
    );

  return (
    <nav className="toc" aria-label={t('page.toc')}>
      <p className="toc-heading">{t('page.toc')}</p>
      <div ref={listRef} className="toc-list">
        {items.map((item) => {
          const active = item.id === activeId;
          return (
            <InlineAction
              key={item.id}
              data-toc-id={item.id}
              onClick={() => selectSection(item)}
              aria-current={active ? 'location' : undefined}
              className="toc-entry"
              data-depth={item.depth}
              data-active={active ? '' : undefined}
              data-glass-host={active ? '' : undefined}
              style={{ paddingLeft: `${0.75 + (item.depth - 1) * 0.7}rem` }}
              title={item.label}
            >
              {active && <TintLayer selected />}
              <span className="line-clamp-2">{item.label}</span>
            </InlineAction>
          );
        })}
      </div>
    </nav>
  );
});
