import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '@/api/client';
import { useAuth } from '@/contexts/AuthContext';
import { useAsync } from '@/hooks/useAsync';
import { useFulltext } from '@/features/reader/useFulltext';
import { isPdfAttachment } from '@/lib/items';
import { ErrorState, Progress } from '@/components/glass/data';
import { toast } from '@ui-sdk/core/toast';
import { CitationExport } from '@/features/reader/CitationExport';
import { ItemPublicCard } from './ItemPublicCard';

export const ItemDetail = memo(function ItemDetail({
  itemKey,
  scope,
  previewItem,
  initialAbstractOpen,
}) {
  const { t } = useTranslation(['item', 'common']);
  const { canEdit, ready, isAuthenticated } = useAuth();
  const {
    data: item,
    error,
    loading,
    refresh,
  } = useAsync(
    (signal) => api.getItem(itemKey, { signal, scope, reuse: !canEdit }),
    [itemKey, scope, canEdit],
    {
      enabled: ready,
      // Search results have full metadata. Library rows only contain display fields.
      initialData:
        !canEdit && previewItem?.key === itemKey && previewItem.itemType ? previewItem : null,
    },
  );
  const { data: attachments } = useAsync(
    (signal) => api.getItemAttachments(itemKey, { signal, scope }),
    [itemKey, scope],
    { enabled: isAuthenticated },
  );
  const fulltext = useFulltext(itemKey, scope, (item || previewItem)?.resources?.fullText);

  const pdfs = (attachments || []).filter(isPdfAttachment);
  const [exportFormat, openExport] = useState(null);

  const openSignedPdf = async (attachment) => {
    try {
      const result = await api.getItemPdfUrl(itemKey, { scope, attachment });
      const url = result.absoluteUrl || result.url;
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      toast.error(t('common:loadFailed', { message: err.message }));
    }
  };

  if (!ready || (loading && !previewItem)) {
    return <Progress />;
  }
  if (error)
    return (
      <ErrorState message={t('common:loadFailed', { message: error.message })} onRetry={refresh} />
    );
  if (!item && !previewItem) return null;

  return (
    <>
      <ItemPublicCard
        scope={scope}
        item={item || previewItem}
        fulltext={fulltext}
        initialAbstractOpen={initialAbstractOpen}
        pdfs={canEdit ? pdfs : pdfs.slice(0, 1)}
        onOpenPdf={openSignedPdf}
        onExport={openExport}
      />
      <CitationExport scope={scope} itemKey={itemKey} format={exportFormat} onChange={openExport} />
    </>
  );
});
