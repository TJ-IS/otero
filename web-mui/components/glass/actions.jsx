'use client';

import { Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GlassInput as Input } from '../liquid-glass/glass-input';
import { GlassCard } from '../liquid-glass/glass-card';
import { GlassDialogClose, GlassDialogContent } from '../liquid-glass/glass-dialog';
import { Checkbox } from '../liquid-glass/controls/Checkbox';
import { useAppTheme } from '../theme-provider';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/useMediaQuery';
import { formGlass, overlayGlass, searchGlass } from './materials';

export { Action, OptionsMenu, Spinner } from './buttons';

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
