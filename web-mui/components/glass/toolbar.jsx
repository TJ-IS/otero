'use client';

import { Button } from '@ui-sdk/react/button';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from '../liquid-glass/glass-button-group';

export { GlassButtonGroupItem };

export function ToolbarGroup({ className, ...props }) {
  return (
    <GlassButtonGroup
      material="clear"
      tint={0.78}
      tempo="quick"
      className={cn('tool-group', className)}
      {...props}
    />
  );
}

// Rows, disclosures and inline text share the material of their containing surface.
export function InlineAction(props) {
  return <Button type="button" data-inline-action="" {...props} />;
}

export function PageButtons({ page, totalPages, loading, onChange, label }) {
  const { t } = useTranslation('common');
  return (
    <ToolbarGroup aria-label={label} size="sm" className="pagination">
      <GlassButtonGroupItem disabled={loading || page <= 1} onClick={() => onChange(page - 1)}>
        {t('prevPage')}
      </GlassButtonGroupItem>
      <GlassButtonGroupSeparator />
      <GlassButtonGroupItem
        disabled={loading || page >= totalPages}
        onClick={() => onChange(page + 1)}
      >
        {t('nextPage')}
      </GlassButtonGroupItem>
    </ToolbarGroup>
  );
}
