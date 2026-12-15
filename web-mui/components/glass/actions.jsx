'use client';

import { Search, LoaderCircle, Check, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GlassButton } from '../liquid-glass/glass-button';
import { GlassInput as Input } from '../liquid-glass/glass-input';
import { GlassCard } from '../liquid-glass/glass-card';
import {
  GlassMenu,
  GlassMenuTrigger,
  GlassMenuContent,
  GlassMenuItem,
  GlassMenuSeparator,
} from '../liquid-glass/glass-menu';
import { GlassDialogClose, GlassDialogContent } from '../liquid-glass/glass-dialog';
import { Checkbox } from '../liquid-glass/controls/Checkbox';
import { useAppTheme } from '../theme-provider';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/useMediaQuery';
import { formGlass, overlayGlass, searchGlass } from './materials';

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

export function GlassInput({ className, size = 'md', placeholder, mobilePlaceholder, ...props }) {
  const { t } = useTranslation('common');
  const mobile = useIsMobile();
  return (
    <Input
      {...formGlass}
      clearLabel={t('clear')}
      size={mobile ? 'lg' : size}
      placeholder={mobile && mobilePlaceholder ? mobilePlaceholder : placeholder}
      className={cn('glass-field', className)}
      {...props}
    />
  );
}

export function QueryField({ className, onKeyDown, ...props }) {
  return (
    <GlassInput
      {...searchGlass}
      start={<Search aria-hidden />}
      enterKeyHint="search"
      className={cn('query w-full', className)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        onKeyDown?.(event);
      }}
      {...props}
    />
  );
}

export function NoteField({ className, ...props }) {
  return (
    <GlassCard className="note-field rounded-2xl" {...formGlass}>
      <textarea className={className} {...props} />
    </GlassCard>
  );
}

export function Tick({ label, ...props }) {
  const { resolved } = useAppTheme();
  return (
    <div className="tick">
      <Checkbox label={label} theme={resolved} size="sm" {...props} />
    </div>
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

export function PanelDialog({ className, children }) {
  const { t } = useTranslation('common');
  return (
    <GlassDialogContent {...overlayGlass} className={cn('panel-dialog', className)}>
      <GlassDialogClose className="dismiss" aria-label={t('close')}>
        <X />
      </GlassDialogClose>
      <div className="panel-scroll">{children}</div>
    </GlassDialogContent>
  );
}
