import { useTranslation } from 'react-i18next';
import { Copy } from 'lucide-react';
import { api } from '@/api/client';
import { useAsync } from '@/hooks/useAsync';
import { copyText } from '@/lib/clipboard';
import { GlassDialog, GlassDialogTitle } from '@/components/liquid-glass/glass-dialog';
import { lazy, Suspense } from 'react';
import { toast } from '@ui-sdk/core/toast';
import { Action, PanelDialog } from '@/components/glass/actions';
import { ErrorState, Progress } from '@/components/glass/data';

const GlassTabs = lazy(() => import('@/components/liquid-glass/glass-tabs'));

function CitationText({ itemKey, format, scope }) {
  const { t } = useTranslation(['item', 'common']);
  const { data, error, loading, refresh } = useAsync(
    (signal) => api.fetchItemExport(itemKey, format, { signal, scope }),
    [itemKey, format, scope],
  );
  async function copy() {
    try {
      await copyText(data);
      toast.success(t('detail.copiedClipboard'));
    } catch {
      toast.error(t('common:copyFailed'));
    }
  }
  if (loading) return <Progress variant="message" />;
  if (error)
    return (
      <ErrorState
        message={t('detail.exportFailed', { message: error.message })}
        onRetry={refresh}
      />
    );
  return (
    <>
      <pre tabIndex={0} className="code export-code">
        {data}
      </pre>
      <div className="dialog-footer">
        <Action primary onClick={copy} disabled={!data}>
          <Copy />
          {t('detail.copy')}
        </Action>
      </div>
    </>
  );
}

export function CitationExport({ itemKey, format, onChange, scope }) {
  const { t } = useTranslation('common');
  return (
    <GlassDialog
      open={Boolean(format)}
      onOpenChange={(open) => {
        if (!open) onChange(null);
      }}
    >
      <PanelDialog className="max-w-2xl">
        <header className="dialog-heading">
          <GlassDialogTitle>{t('cite')}</GlassDialogTitle>
          <Suspense fallback={null}>
            <GlassTabs
              aria-label={t('cite')}
              size="sm"
              value={format || 'bibtex'}
              onValueChange={onChange}
              options={[
                { value: 'bibtex', label: 'BibTeX' },
                { value: 'ris', label: 'RIS' },
              ]}
            />
          </Suspense>
        </header>
        {format && (
          <CitationText
            scope={scope}
            key={`${itemKey}-${format}`}
            itemKey={itemKey}
            format={format}
          />
        )}
      </PanelDialog>
    </GlassDialog>
  );
}
