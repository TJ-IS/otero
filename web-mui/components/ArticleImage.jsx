'use client';

import Image from 'next/image';
import { useTranslation } from 'react-i18next';
import { PanelDialog } from './glass/actions';
import { GlassDialog, GlassDialogTitle } from './liquid-glass/glass-dialog';

export function ArticleImage({ src, alt, className }) {
  if (!src) return null;
  return (
    <Image
      unoptimized
      width={0}
      height={0}
      style={{ width: 'auto', height: 'auto' }}
      src={src}
      alt={alt || ''}
      className={className}
    />
  );
}

export function ImageLightbox({ src, alt, open, onOpenChange }) {
  const { t } = useTranslation('item');
  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <PanelDialog className="lightbox-modal max-w-[92vw] max-h-[92vh]">
        <GlassDialogTitle className="sr-only">{alt || t('page.imagePreview')}</GlassDialogTitle>
        <ArticleImage src={src} alt={alt} className="lightbox-image" />
        {alt && <p className="lightbox-caption">{alt}</p>}
      </PanelDialog>
    </GlassDialog>
  );
}
