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
      icon={loading && icon ? <Spinner /> : icon}
      pull={false}
      tempo="quick"
      aria-label={compact ? props.title : undefined}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      {...props}
    />
  );
}

const fieldOptics = {
  shadow: 0.12,
  shadowSoftness: 0.5,
  shadowOffset: 0.45,
  light: 0.3,
  refraction: 0.3,
  rim: 0.3,
  saturation: 1,
  cursorLight: false,
};

export function GlassInput(props) {
  return <Input optics={fieldOptics} tint={0.9} {...props} />;
}

export function QueryField({ className, ...props }) {
  const { t } = useTranslation('common');
  return (
    <GlassInput
      start={<Search aria-hidden />}
      clearLabel={t('clear')}
      className={cn('query w-full', className)}
      {...props}
    />
  );
}

export function NoteField({ className, ...props }) {
  return (
    <GlassCard className="note-field rounded-2xl" tint={0.9} optics={fieldOptics}>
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
    <GlassDialogContent tint={0.9} className={cn('panel-dialog', className)}>
      <GlassDialogClose className="dismiss" aria-label={t('close')}>
        <X />
      </GlassDialogClose>
      <div className="panel-scroll">{children}</div>
    </GlassDialogContent>
  );
}
