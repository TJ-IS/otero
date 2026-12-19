import { useTranslation } from 'react-i18next';
import { PanelDialog } from '@/components/glass/actions';
import { GlassDialog, GlassDialogTitle } from '@/components/liquid-glass/glass-dialog';

export function articleImageUrl(src, scope) {
  if (!src?.startsWith('/api/attachments/')) return src;
  const url = new URL(src, 'https://otero.local');
  url.searchParams.set('scope', scope);
  return url.pathname + url.search + url.hash;
}

export function ArticleImage({ src, alt, className, loading = 'lazy' }) {
  if (!src) return null;
  return (
    <img
      src={src}
      loading={loading}
      decoding="async"
      alt={alt || ''}
      className={className}
      style={{ width: 'auto', height: 'auto' }}
    />
  );
}

export function ImageLightbox({ src, alt, open, onOpenChange }) {
  const { t } = useTranslation('item');
  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <PanelDialog className="lightbox-modal max-w-[92vw] max-h-[92vh]">
        <GlassDialogTitle className="sr-only">{alt || t('page.imagePreview')}</GlassDialogTitle>
        <ArticleImage src={src} alt={alt} className="lightbox-image" loading="eager" />
        {alt && <p className="lightbox-caption">{alt}</p>}
      </PanelDialog>
    </GlassDialog>
  );
}
