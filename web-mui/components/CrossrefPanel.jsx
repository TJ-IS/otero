import { ToolbarGroup, GlassButtonGroupItem } from '@/components/glass/toolbar';
import { EmptyState, ErrorState, Progress, Status } from '@/components/glass/data';
import { Action, Tick, PanelDialog } from '@/components/glass/actions';
import {
  GlassDialog,
  GlassDialogTitle,
  GlassDialogDescription,
} from '@/components/liquid-glass/glass-dialog';
import { toast } from '@/components/liquid-glass/glass-toast';
import { memo, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Globe, CheckCircle2, Users } from 'lucide-react';

const STATUS_VARIANTS = {
  match: { variant: 'success' },
  missing: { variant: 'warning' },
  conflict: { variant: 'destructive' },
};

function StatusBadge({ status }) {
  const { t } = useTranslation('item');
  const m = STATUS_VARIANTS[status] || STATUS_VARIANTS.match;
  return (
    <Status variant={m.variant} className="font-normal">
      {t(`crossref.status.${status}`, { defaultValue: status })}
    </Status>
  );
}

function FieldRow({ field, checked, onToggle }) {
  const { t } = useTranslation(['item', 'common']);
  const changeable = field.status === 'missing' || field.status === 'conflict';
  const fieldLabel = t(`field.${field.field}`, field.field);
  return (
    <div className="selection-row" data-disabled={!changeable ? '' : undefined}>
      <Tick label={fieldLabel} checked={checked} onChange={onToggle} disabled={!changeable} />
      <div className="selection-copy">
        <div className="selection-title">
          <span>{fieldLabel}</span>
          <StatusBadge status={field.status} />
        </div>
        <div className="comparison-fields">
          <div className="selection-detail">
            <span className="muted">{t('crossref.current')}</span>
            <span className="break-all">{field.current || <em>{t('crossref.empty')}</em>}</span>
          </div>
          {changeable && (
            <div className="selection-detail">
              <span className="muted">{t('crossref.suggestedSource')}</span>
              <strong className="break-all">{field.suggested}</strong>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export const CrossrefPanel = memo(function CrossrefPanel({
  open,
  onOpenChange,
  result,
  loading,
  error,
  onApply,
}) {
  const { t } = useTranslation(['item', 'common']);
  const [fieldSel, setFieldSel] = useState({});
  const [applyCreators, setApplyCreators] = useState(false);
  const [applyItemType, setApplyItemType] = useState(false);

  useEffect(() => {
    if (!result) {
      setFieldSel({});
      setApplyCreators(false);
      setApplyItemType(false);
      return;
    }
    const fs = {};
    (result.fields || []).forEach((f) => {
      fs[f.field] = f.status === 'missing';
    });
    setFieldSel(fs);
    setApplyCreators(result.creators?.status === 'missing');
    setApplyItemType(
      Boolean(result.suggestedItemType) && result.suggestedItemType !== result.itemType,
    );
  }, [result]);

  const changeableFields = useMemo(
    () => (result?.fields || []).filter((f) => f.status === 'missing' || f.status === 'conflict'),
    [result],
  );
  const conflictFields = useMemo(
    () => (result?.fields || []).filter((f) => f.status === 'conflict'),
    [result],
  );
  const missingFields = useMemo(
    () => (result?.fields || []).filter((f) => f.status === 'missing'),
    [result],
  );

  const selectedFieldCount = Object.values(fieldSel).filter(Boolean).length;
  const totalSelected = selectedFieldCount + (applyCreators ? 1 : 0) + (applyItemType ? 1 : 0);

  const selectFillable = () => {
    const fs = {};
    missingFields.forEach((f) => {
      fs[f.field] = true;
    });
    setFieldSel(fs);
    setApplyCreators(result?.creators?.status === 'missing');
  };
  const selectConflicts = () => {
    const fs = { ...fieldSel };
    conflictFields.forEach((f) => {
      fs[f.field] = true;
    });
    setFieldSel(fs);
    if (result?.creators?.status === 'conflict') setApplyCreators(true);
  };
  const selectNone = () => {
    setFieldSel({});
    setApplyCreators(false);
    setApplyItemType(false);
  };

  const handleApply = () => {
    if (totalSelected === 0) {
      toast.info(t('crossref.noSelection'));
      return;
    }
    const acceptedFields = {};
    (result?.fields || []).forEach((f) => {
      if (fieldSel[f.field]) acceptedFields[f.field] = f.suggested ?? '';
    });
    const acceptedCreators = applyCreators
      ? (result?.creators?.suggested || []).map((c, i) => ({
          firstName: c.firstName || '',
          lastName: c.lastName || '',
          creatorType: c.creatorType || 'author',
          fieldMode: c.fieldMode || 0,
          orderIndex: i,
        }))
      : null;
    onApply({
      fields: acceptedFields,
      creators: acceptedCreators,
      itemType: applyItemType ? result.suggestedItemType : null,
    });
  };

  const creatorsChangeable =
    result?.creators &&
    (result.creators.status === 'missing' || result.creators.status === 'conflict');

  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <PanelDialog className="max-w-3xl max-h-[85vh] flex flex-col p-0">
        <header className="dialog-heading px-6 pt-6 pb-3 border-b">
          <GlassDialogTitle className="flex items-center gap-2">
            <Globe className="size-5" /> {t('crossref.title')}
          </GlassDialogTitle>
          <GlassDialogDescription>
            {result ? (
              <>
                DOI <span className="font-mono text-current">{result.doi}</span>
                {' · '}
                <span className="text-[var(--orange)]">
                  {t('crossref.summaryMissing', { count: result.summary?.missing || 0 })}
                </span>
                {' · '}
                <span className="text-[var(--red)]">
                  {t('crossref.summaryConflict', { count: result.summary?.conflict || 0 })}
                </span>
                {' · '}
                <span className="muted">
                  {t('crossref.summaryMatch', { count: result.summary?.match || 0 })}
                </span>
              </>
            ) : (
              t('crossref.hint')
            )}
          </GlassDialogDescription>
        </header>

        {loading ? (
          <Progress variant="message" label={t('crossref.loading')} />
        ) : error ? (
          <ErrorState message={error} />
        ) : result ? (
          <>
            <div className="dialog-toolbar">
              <div>
                {changeableFields.length === 0 && !creatorsChangeable
                  ? t('crossref.allMatch')
                  : t('crossref.reviewConflicts')}
              </div>
              <ToolbarGroup className="selection-tools" size="sm" aria-label={t('crossref.title')}>
                <GlassButtonGroupItem onClick={selectFillable}>
                  {t('crossref.selectFillable')}
                </GlassButtonGroupItem>
                {conflictFields.length > 0 && (
                  <GlassButtonGroupItem onClick={selectConflicts}>
                    {t('crossref.includeConflicts')}
                  </GlassButtonGroupItem>
                )}
                <GlassButtonGroupItem onClick={selectNone}>
                  {t('crossref.clear')}
                </GlassButtonGroupItem>
              </ToolbarGroup>
            </div>

            <div className="dialog-scroll">
              {result.suggestedItemType && result.suggestedItemType !== result.itemType && (
                <div className="selection-row mb-2">
                  <Tick
                    label={t('crossref.type')}
                    checked={applyItemType}
                    onChange={(v) => setApplyItemType(!!v)}
                  />
                  <div className="selection-copy">
                    <div className="selection-title">
                      <span>{t('crossref.type')}</span>
                      <StatusBadge status="conflict" />
                    </div>
                    <div className="selection-detail">
                      {t('crossref.currentType', { type: result.itemType })}
                      <span className="mx-1.5">→</span>
                      <strong>{result.suggestedItemType}</strong>
                    </div>
                  </div>
                </div>
              )}

              <h3 className="dialog-section-title">{t('crossref.fields')}</h3>
              <div className="selection-list">
                {(result.fields || []).map((f) => (
                  <FieldRow
                    key={f.field}
                    field={f}
                    checked={!!fieldSel[f.field]}
                    onToggle={(v) => setFieldSel((s) => ({ ...s, [f.field]: !!v }))}
                  />
                ))}
              </div>

              {result.creators && (
                <>
                  <h3 className="dialog-section-title mt-5">
                    <Users className="size-3.5" /> {t('crossref.authors')}
                  </h3>
                  <div
                    className="selection-row"
                    data-disabled={!creatorsChangeable ? '' : undefined}
                  >
                    <Tick
                      label={t('crossref.authorList')}
                      checked={applyCreators}
                      onChange={(v) => setApplyCreators(!!v)}
                      disabled={!creatorsChangeable}
                    />
                    <div className="selection-copy">
                      <div className="selection-title">
                        <span>{t('crossref.authorList')}</span>
                        <StatusBadge status={result.creators.status} />
                      </div>
                      <div className="selection-detail">
                        <span className="muted">{t('crossref.current')}</span>
                        {result.creators.current?.length ? (
                          result.creators.current.map((c) => c.label).join('; ')
                        ) : (
                          <em>{t('crossref.empty')}</em>
                        )}
                      </div>
                      {creatorsChangeable && (
                        <div className="selection-detail">
                          <span className="muted">{t('crossref.suggestedSource')}</span>
                          <strong>
                            {result.creators.suggested.map((c) => c.label).join('; ')}
                          </strong>
                        </div>
                      )}
                      {applyCreators && (
                        <p className="text-[var(--orange)]">{t('crossref.replaceAuthors')}</p>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="dialog-footerbar">
              <span className="muted text-[11px]">{t('crossref.applyDraftHint')}</span>
              <div className="flex items-center gap-2">
                <Action size="sm" onClick={() => onOpenChange(false)}>
                  {t('common:cancel')}
                </Action>
                <Action primary size="sm" onClick={handleApply} disabled={totalSelected === 0}>
                  <CheckCircle2 className="size-3.5" />
                  {t('crossref.applyDraft', { count: totalSelected })}
                </Action>
              </div>
            </div>
          </>
        ) : (
          <EmptyState title={t('crossref.noResult')} />
        )}
      </PanelDialog>
    </GlassDialog>
  );
});
