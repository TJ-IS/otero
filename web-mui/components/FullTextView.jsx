import { overlayGlass } from '@/components/glass/materials';
import { Status, EmptyState, ErrorState, Progress } from '@/components/glass/data';
import { Action, Spinner } from '@/components/glass/actions';
import {
  GlassDialog,
  GlassDialogContent,
  GlassDialogTitle,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogClose,
} from '@/components/liquid-glass/glass-dialog';
import { toast } from '@ui-sdk/core/toast';
import { memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '@/api/client';
import { useAsync } from '@/hooks/useAsync';
import { useAuth } from '@/contexts/AuthContext';
import { ArticleBody } from './ArticleBody';

const NO_REFERENCES = [];

function ProgressInfo({ row }) {
  const { t } = useTranslation('item');
  if (row?.state === 'running' && row.totalPages) {
    return (
      <span className="meta-text">
        {t('fulltext.pages', { extracted: row.extractedPages ?? 0, total: row.totalPages })}
      </span>
    );
  }
  return null;
}

function StateBadge({ state }) {
  const { t } = useTranslation('item');
  const map = {
    idle: 'secondary',
    pending: 'secondary',
    running: 'secondary',
    converting: 'secondary',
    done: 'default',
    failed: 'destructive',
  };
  return (
    <Status variant={map[state] || 'secondary'}>
      {t(`fulltextStatus.${state}`, { defaultValue: state })}
    </Status>
  );
}

export const FullTextView = memo(function FullTextView({ itemKey, fulltext, scope, hasPdf }) {
  const { t } = useTranslation(['item', 'common']);
  const { canEdit } = useAuth();
  const { data: row, error, loading, refresh, active: isActive, state } = fulltext;
  const { data: structure } = useAsync(
    (signal) => api.getFulltextStructure(itemKey, { signal, scope }),
    [itemKey, scope, row?.completedAt],
    { enabled: state === 'done' },
  );
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const triggerParse = useCallback(
    async ({ force = false } = {}) => {
      if (busy || !hasPdf) return;
      if (!canEdit) {
        toast.error(t('common:connectWhitelistFirst'));
        return;
      }
      setBusy(true);
      try {
        await api.parseFulltext(itemKey, { force, scope });
        toast.success(t('fulltext.submitted'));
        refresh();
      } catch (err) {
        toast.error(t('fulltext.submitFailed', { message: err.message }));
      } finally {
        setBusy(false);
      }
    },
    [itemKey, refresh, canEdit, t, busy, scope, hasPdf],
  );

  const removeFulltext = useCallback(async () => {
    if (busy) return;
    if (!canEdit) {
      toast.error(t('common:connectWhitelistFirst'));
      return;
    }
    setBusy(true);
    try {
      await api.deleteFulltext(itemKey, scope);
      toast.success(t('fulltext.deleted'));
      refresh();
    } catch (err) {
      toast.error(t('fulltext.deleteFailed', { message: err.message }));
    } finally {
      setBusy(false);
    }
  }, [itemKey, refresh, canEdit, t, busy, scope]);

  if (loading && !isActive) return <Progress />;
  if (error) {
    return <ErrorState message={t('fulltext.loadFailed')} onRetry={refresh} />;
  }

  return (
    <div className="fulltext-view">
      {/* Toolbar */}
      <div className="fulltext-toolbar">
        <StateBadge state={state} />
        <ProgressInfo row={row} />
        <div className="fulltext-actions">
          {canEdit && state === 'done' && (
            <>
              {hasPdf && (
                <Action
                  size="sm"
                  onClick={() => triggerParse({ force: true })}
                  disabled={busy}
                  title={t('fulltext.reparse')}
                >
                  <RefreshCw className="size-3.5" /> {t('fulltext.reparse')}
                </Action>
              )}
              <Action
                size="sm"
                danger
                onClick={() => setConfirmDelete(true)}
                disabled={busy}
                title={t('fulltext.delete')}
              >
                <Trash2 className="size-3.5" />
              </Action>
              <GlassDialog alert open={confirmDelete} onOpenChange={setConfirmDelete}>
                <GlassDialogContent {...overlayGlass}>
                  <GlassDialogTitle>{t('fulltext.delete')}</GlassDialogTitle>
                  <GlassDialogDescription>{t('fulltext.deleteConfirm')}</GlassDialogDescription>
                  <GlassDialogFooter>
                    <GlassDialogClose>{t('common:cancel')}</GlassDialogClose>
                    <GlassDialogClose variant="destructive" onClick={removeFulltext}>
                      {t('common:delete')}
                    </GlassDialogClose>
                  </GlassDialogFooter>
                </GlassDialogContent>
              </GlassDialog>
            </>
          )}
          {canEdit && hasPdf && state === 'idle' && (
            <Action size="sm" onClick={() => triggerParse()} disabled={busy}>
              <FileText className="size-3.5" /> {t('fulltext.parse')}
            </Action>
          )}
          {canEdit && hasPdf && state === 'failed' && (
            <Action size="sm" onClick={() => triggerParse({ force: true })} disabled={busy}>
              <RefreshCw className="size-3.5" /> {t('common:retry')}
            </Action>
          )}
          {isActive && (
            <Action size="sm" disabled>
              <Spinner size="sm" /> {t('fulltext.processing')}
            </Action>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="fulltext-body">
        {state === 'idle' && (
          <EmptyState
            icon={FileText}
            title={t('fulltext.idleHint')}
            description={t('fulltext.idleHint2')}
          />
        )}

        {isActive && (
          <Progress
            variant="message"
            label={
              <>
                <strong>{t(`fulltextStatus.${state}`)}…</strong>
                <span className="meta-text">{t('fulltext.autoRefresh')}</span>
              </>
            }
          />
        )}

        {state === 'failed' && (
          <ErrorState
            message={t('fulltext.parseFailed')}
            description={row?.errMsg || t('common:unknownError')}
          />
        )}

        {state === 'done' && (
          <div className="fulltext-scroll">
            <ArticleBody fulltext={fulltext} references={structure?.references ?? NO_REFERENCES} />
          </div>
        )}
      </div>
    </div>
  );
});
