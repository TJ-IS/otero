import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { overlayGlass } from '@/components/glass/materials';
import {
  GlassDialog,
  GlassDialogContent,
  GlassDialogClose,
  GlassDialogTitle,
  GlassDialogDescription,
  GlassDialogFooter,
} from '@/components/liquid-glass/glass-dialog';
import { GlassSlideToConfirm } from '@/components/liquid-glass/glass-slide-to-confirm';
import { useIsMobile } from '@/hooks/useMediaQuery';

export default function BatchParseDialog({ total, batchParsing, batchParseAll, onClose }) {
  const { t } = useTranslation(['library', 'common']);
  const isMobile = useIsMobile();
  const [submitted, setSubmitted] = useState(false);
  return (
    <GlassDialog
      alert
      open
      onOpenChange={(next) => {
        if (!batchParsing && !next) onClose();
      }}
    >
      <GlassDialogContent {...overlayGlass} className="batch-confirm">
        <GlassDialogTitle>{t('table.batchParse')}</GlassDialogTitle>
        <GlassDialogDescription>
          {t('table.itemCount', { count: total })} · {t('table.batchParseTitle')}
        </GlassDialogDescription>
        {isMobile ? (
          <GlassSlideToConfirm
            size="sm"
            key={total}
            onConfirm={async () => {
              await batchParseAll();
              setSubmitted(true);
            }}
            pendingLabel={t('table.batchPending')}
            successLabel={t('table.batchDone')}
            errorLabel={t('table.retrySlide', { count: total })}
          >
            {t('table.slide', { count: total })}
          </GlassSlideToConfirm>
        ) : null}
        <GlassDialogFooter>
          <GlassDialogClose disabled={batchParsing}>
            {t(submitted ? 'common:close' : 'common:cancel')}
          </GlassDialogClose>
          {!isMobile && (
            <GlassDialogClose
              variant="solid"
              disabled={batchParsing}
              onClick={async (event) => {
                event.preventDefault();
                try {
                  await batchParseAll();
                  onClose();
                } catch {}
              }}
            >
              {t('common:confirm')}
            </GlassDialogClose>
          )}
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}
