'use client';

import { LoaderCircle, Check } from 'lucide-react';
import { GlassButton } from '../liquid-glass/glass-button';
import { cn } from '@/lib/utils';
import {
  GlassMenu,
  GlassMenuTrigger,
  GlassMenuContent,
  GlassMenuItem,
  GlassMenuSeparator,
} from '../liquid-glass/glass-menu';

export function Action({ primary, danger, compact, loading, disabled, icon, className, ...props }) {
  return (
    <GlassButton
      className={cn(
        'action',
        primary && 'primary',
        danger && 'danger',
        compact && 'symbol',
        className,
      )}
      material={primary || danger ? 'tinted' : 'clear'}
      size={compact ? 'sm' : 'md'}
      icon={loading && icon ? <Spinner /> : icon}
      pull={false}
      tempo="quick"
      {...(compact && props.title ? { 'aria-label': props.title } : {})}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      {...props}
    />
  );
}

export function Spinner({ size }) {
  return <LoaderCircle aria-hidden className="animate-spin" size={size === 'lg' ? 28 : 16} />;
}

export function OptionsMenu({ label, icon, items, children, className }) {
  return (
    <GlassMenu tempo="quick">
      <GlassMenuTrigger
        className={cn('options-trigger', className)}
        aria-label={label}
        title={label}
      >
        {icon}
        {children}
      </GlassMenuTrigger>
      <GlassMenuContent align="end" className="options">
        {items.map((entry, index) =>
          entry === 'separator' ? (
            <GlassMenuSeparator key={index} />
          ) : (
            <GlassMenuItem
              key={index}
              disabled={entry.disabled}
              destructive={entry.destructive}
              onSelect={entry.onSelect}
            >
              {entry.icon}
              <span className="min-w-0 flex-1 truncate">{entry.label}</span>
              {entry.checked && <Check size={16} />}
            </GlassMenuItem>
          ),
        )}
      </GlassMenuContent>
    </GlassMenu>
  );
}
