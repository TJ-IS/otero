import { lazy, memo, Suspense, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '@/api/client';
import { useAuth } from '@/contexts/AuthContext';
import { useAsync } from '@/hooks/useAsync';
import { useFulltext } from '@/hooks/useFulltext';
import { isPdfAttachment } from '@/lib/items';
import { ErrorState, Progress } from './glass/data';
import { toast } from '@ui-sdk/core/toast';
import { CitationExport } from './CitationExport';
import { ItemPublicCard } from './ItemPublicCard';

const ItemEditor = lazy(() => import('./ItemEditor'));

export const ItemDetail = memo(function ItemDetail({
  itemKey,
  scope,
  previewItem,
  initialAbstractOpen,
  onDeleted,
  onChanged,
  onDirtyChange,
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
    { enabled: ready },
  );
  const { data: attachments } = useAsync(
    (signal) => api.getItemAttachments(itemKey, { signal, scope }),
    [itemKey, scope],
    { enabled: isAuthenticated },
  );
  const fulltext = useFulltext(itemKey, scope);

  const [editing, setEditing] = useState(false);
  const [activePdfKey, setActivePdfKey] = useState(null);
  const [exportFormat, openExport] = useState(null);

  useEffect(() => {
    const pdfs = (attachments || []).filter(isPdfAttachment);
    setActivePdfKey(pdfs[0]?.key || null);
  }, [attachments]);

  const openSignedPdf = async () => {
    if (!itemKey || !activePdfKey) return;
    try {
      const result = await api.getItemPdfUrl(itemKey, { scope, attachment: activePdfKey });
      const url = result.absoluteUrl || result.url;
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      toast.error(t('common:loadFailed', { message: err.message }));
    }
  };

  if (!ready || (loading && (!previewItem || editing))) {
    return <Progress />;
  }
  if (error)
    return (
      <ErrorState message={t('common:loadFailed', { message: error.message })} onRetry={refresh} />
    );
  if (!item && !previewItem) return null;

  return (
    <>
      {canEdit && editing ? (
        <Suspense fallback={<Progress />}>
          <ItemEditor
            item={item}
            scope={scope}
            attachments={attachments}
            activePdfKey={activePdfKey}
            setActivePdfKey={setActivePdfKey}
            openSignedPdf={openSignedPdf}
            openExport={openExport}
            fulltext={fulltext}
            refresh={refresh}
            onPreview={() => setEditing(false)}
            onDeleted={onDeleted}
            onChanged={onChanged}
            onDirtyChange={onDirtyChange}
          />
        </Suspense>
      ) : (
        <ItemPublicCard
          scope={scope}
          item={item || previewItem}
          fulltext={fulltext}
          initialAbstractOpen={initialAbstractOpen}
          onOpenPdf={isAuthenticated && activePdfKey ? openSignedPdf : null}
          onEdit={canEdit && item ? () => setEditing(true) : null}
          onExport={openExport}
        />
      )}
      <CitationExport scope={scope} itemKey={itemKey} format={exportFormat} onChange={openExport} />
    </>
  );
});
