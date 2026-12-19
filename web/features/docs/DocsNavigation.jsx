import { workspaceScroller } from '@/components/browse-history';
import { TintLayer } from '@/components/glass/data';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ENDPOINTS } from './endpoints';

export function DocsNavigation() {
  const { t } = useTranslation('docs');
  const nav = useRef(null);
  const [active, setActive] = useState('api-intro');
  useEffect(() => {
    const links = Array.from(nav.current.querySelectorAll('a'));
    const sections = links
      .map((link) => document.getElementById(link.hash.slice(1)))
      .filter(Boolean);
    if (!sections.length) return;
    const body = nav.current.closest('.workspace-body');
    let scroller, margin, offsets;
    let frame = 0;
    function update() {
      frame = 0;
      const current = scroller.scrollTop + margin + 4;
      const bottom =
        scroller.scrollTop > 0 &&
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      const index = bottom
        ? sections.length - 1
        : Math.max(
            0,
            offsets.findLastIndex((offset) => offset <= current),
          );
      setActive(sections[index].id);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    function measure() {
      scroller = workspaceScroller();
      margin = parseFloat(getComputedStyle(sections[0]).scrollMarginTop) || 0;
      const top = scroller.scrollTop;
      offsets = sections.map((section) => section.getBoundingClientRect().top + top);
      schedule();
    }
    const observer = new ResizeObserver(measure);
    observer.observe(document.getElementById('api-intro'));
    measure();
    function jump() {
      const target = sections.find((section) => `#${section.id}` === location.hash);
      if (target) {
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'start' });
        schedule();
      }
    }
    jump();
    body.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('hashchange', jump);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      body.removeEventListener('scroll', schedule);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('hashchange', jump);
      window.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    const box = nav.current;
    const link = box.querySelector('[aria-current]');
    if (!link) return;
    const rect = link.getBoundingClientRect(),
      root = box.getBoundingClientRect();
    if (rect.bottom > root.bottom || rect.top < root.top)
      box.scrollTop += rect.top - root.top - box.clientHeight / 2;
    if (rect.right > root.right || rect.left < root.left)
      box.scrollLeft += rect.left - root.left - box.clientWidth / 2;
  }, [active]);
  const links = [
    ['api-intro', t('nav.api')],
    ['api-filters', t('api.filterTitle')],
    ['api-endpoints', t('api.endpointsTitle')],
    ...ENDPOINTS.map((entry) => [
      `endpoint-${entry.id}`,
      <code key={entry.id}>{entry.path.replace('/api/open/v1', '')}</code>,
    ]),
  ];
  return (
    <nav ref={nav} className="docs-nav" aria-label={t('api.endpointsTitle')}>
      {links.map(([id, label]) => (
        <a
          key={id}
          href={`#${id}`}
          aria-current={id === active ? 'location' : undefined}
          data-glass-host={id === active ? '' : undefined}
        >
          {id === active && <TintLayer selected />}
          {label}
        </a>
      ))}
    </nav>
  );
}
