import { useTranslation } from 'react-i18next';
import { overlayGlass } from './glass/materials';
import {
  GlassDialog,
  GlassDialogContent,
  GlassDialogTitle,
  GlassDialogClose,
} from './liquid-glass/glass-dialog';

export default function NavigatorDialog({ open, onOpenChange, reader, children }) {
  const { t } = useTranslation('common');
  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <GlassDialogContent {...overlayGlass} className="navigator" data-more={!reader}>
        <header>
          <GlassDialogTitle>{t('allSections')}</GlassDialogTitle>
          <GlassDialogClose>{t('close')}</GlassDialogClose>
        </header>
        {children}
      </GlassDialogContent>
    </GlassDialog>
  );
}
