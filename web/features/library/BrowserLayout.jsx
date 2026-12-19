import { cn } from '@/lib/utils';

export function BrowserLayout({ className, column, children, ...props }) {
  return (
    <div className={cn('browser', className)} {...props}>
      <div className="browser-column">{column}</div>
      {children}
    </div>
  );
}

export function InspectorPane({ label, bar, children, scrollRef }) {
  return (
    <aside className="inspector" aria-label={label}>
      {bar}
      <div className="inspector-scroll" ref={scrollRef}>
        {children}
      </div>
    </aside>
  );
}
