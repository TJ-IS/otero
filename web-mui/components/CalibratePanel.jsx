import { ToolbarGroup, GlassButtonGroupItem } from '@/components/glass/toolbar';
import { EmptyState, ErrorState, Progress, Status } from '@/components/glass/data';
import { Action, Tick, PanelDialog } from '@/components/glass/actions';
import {
  GlassDialog,
  GlassDialogTitle,
  GlassDialogDescription,
} from '@/components/liquid-glass/glass-dialog';
import { toast } from '@/components/liquid-glass/glass-toast';
import { copyText } from '@/lib/clipboard';
import { memo, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Wand2, CheckCircle2, ChevronRight, ChevronDown, Copy, Check } from 'lucide-react';

const STATUS_VARIANTS = {
  correct: { variant: 'success' },
  incorrect: { variant: 'destructive' },
  missing: { variant: 'warning' },
  extra: { variant: 'secondary' },
};

const ACCURACY_CLS = {
  high: 'text-[var(--green)]',
  medium: 'text-[var(--orange)]',
  low: 'text-[var(--red)]',
  unknown: 'muted',
};

function StatusBadge({ status }) {
  const { t } = useTranslation('item');
  const m = STATUS_VARIANTS[status] || STATUS_VARIANTS.correct;
  return (
    <Status variant={m.variant} className="font-normal">
      {t(`calibrate.status.${status}`, { defaultValue: status })}
    </Status>
  );
}

function confidencePct(c) {
  const n = typeof c === 'number' ? c : parseFloat(c);
  if (Number.isNaN(n)) return null;
  return Math.round(n * 100);
}

function DebugBlock({ label, content, copied, onCopy }) {
  const { t } = useTranslation(['item', 'common']);
  return (
    <div>
      <div className="section-heading mb-2">
        <span className="micro-label">{label}</span>
        <Action
          size="sm"
          onClick={() => onCopy(content)}
          icon={copied ? <Check /> : <Copy />}
          iconPosition="start"
        >
          {copied ? t('common:copied') : t('calibrate.copy')}
        </Action>
      </div>
      <pre className="debug-pre">{content || t('calibrate.empty')}</pre>
    </div>
  );
}

function FieldRow({ field, checked, onToggle }) {
  const { t } = useTranslation('item');
  const changed = field.suggested !== field.current && field.status !== 'correct';
  const pct = confidencePct(field.confidence);
  const isCorrect = field.status === 'correct';
  const fieldLabel = t(`field.${field.field}`, field.field);

  return (
    <div className="selection-row" data-disabled={isCorrect || !changed ? '' : undefined}>
      <Tick
        label={fieldLabel}
        checked={checked}
        onChange={onToggle}
        disabled={isCorrect || !changed}
      />
      <div className="selection-copy">
        <div className="selection-title">
          <span>{fieldLabel}</span>
          <StatusBadge status={field.status} />
          {pct != null && (
            <span className="muted text-[11px] tabular-nums">
              {t('calibrate.confidencePct', { pct })}
            </span>
          )}
        </div>
        <div className="comparison-fields">
          <div className="selection-detail">
            <span className="muted">{t('calibrate.current')}</span>
            <span className="break-all">{field.current || <em>{t('calibrate.empty')}</em>}</span>
          </div>
          {changed && (
            <div className="selection-detail">
              <span className="muted">{t('calibrate.suggested')}</span>
              <strong className="break-all">
                {field.suggested || <em className="muted">{t('calibrate.clearValue')}</em>}
              </strong>
            </div>
          )}
          {field.reason && <div className="selection-detail">{field.reason}</div>}
        </div>
      </div>
    </div>
  );
}

function CreatorRow({ creator, checked, onToggle }) {
  const { t } = useTranslation('item');
  const cur = creator.current || {};
  const sug = creator.suggested || {};
  const curName = [cur.lastName, cur.firstName].filter(Boolean).join(', ') || t('calibrate.empty');
  const sugName = [sug.lastName, sug.firstName].filter(Boolean).join(', ') || t('calibrate.empty');
  const changed = curName !== sugName && creator.status !== 'correct';
  const pct = confidencePct(creator.confidence);
  const isCorrect = creator.status === 'correct';

  return (
    <div className="selection-row" data-disabled={isCorrect || !changed ? '' : undefined}>
      <Tick
        label={t('calibrate.authorN', { n: (creator.index ?? 0) + 1 })}
        checked={checked}
        onChange={onToggle}
        disabled={isCorrect || !changed}
      />
      <div className="selection-copy">
        <div className="selection-title">
          <span>
            {t('calibrate.authorN', { n: (creator.index ?? 0) + 1 })}
            <span className="muted font-normal"> · {cur.creatorType || 'author'}</span>
          </span>
          <StatusBadge status={creator.status} />
          {pct != null && (
            <span className="muted text-[11px] tabular-nums">
              {t('calibrate.confidencePct', { pct })}
            </span>
          )}
        </div>
        <div className="comparison-fields">
          <div className="selection-detail">
            <span className="muted">{t('calibrate.current')}</span>
            {curName}
          </div>
          {changed && (
            <div className="selection-detail">
              <span className="muted">{t('calibrate.suggested')}</span>
              <strong>{sugName}</strong>
            </div>
          )}
          {creator.reason && <div className="selection-detail">{creator.reason}</div>}
        </div>
      </div>
    </div>
  );
}

export const CalibratePanel = memo(function CalibratePanel({
  open,
  onOpenChange,
  result,
  loading,
  error,
  onApply,
}) {
  const { t } = useTranslation(['item', 'common']);
  const [fieldSel, setFieldSel] = useState({});
  const [creatorSel, setCreatorSel] = useState({});
  const [debugOpen, setDebugOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState(null);

  const copyDebug = async (key, text) => {
    try {
      await copyText(text || '');
      setCopiedKey(key);
      toast.success(t('common:copied'));
      setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1500);
    } catch {
      toast.error(t('common:copyFailed'));
    }
  };

  useEffect(() => {
    if (!result) {
      setFieldSel({});
      setCreatorSel({});
      return;
    }
    const fs = {};
    (result.fields || []).forEach((f) => {
      const changed = f.suggested !== f.current && f.status !== 'correct';
      fs[f.field] = changed;
    });
    const cs = {};
    (result.creators || []).forEach((c) => {
      const cur = c.current || {};
      const sug = c.suggested || {};
      const curName = [cur.lastName, cur.firstName].filter(Boolean).join(', ');
      const sugName = [sug.lastName, sug.firstName].filter(Boolean).join(', ');
      cs[String(c.index ?? 0)] = curName !== sugName && c.status !== 'correct';
    });
    setFieldSel(fs);
    setCreatorSel(cs);
  }, [result]);

  const changeableFields = useMemo(
    () => (result?.fields || []).filter((f) => f.suggested !== f.current && f.status !== 'correct'),
    [result],
  );
  const changeableCreators = useMemo(
    () =>
      (result?.creators || []).filter((c) => {
        const cur = c.current || {};
        const sug = c.suggested || {};
        return (
          [cur.lastName, cur.firstName].join(',') !== [sug.lastName, sug.firstName].join(',') &&
          c.status !== 'correct'
        );
      }),
    [result],
  );

  const selectedFieldCount = Object.values(fieldSel).filter(Boolean).length;
  const selectedCreatorCount = Object.values(creatorSel).filter(Boolean).length;
  const totalSelected = selectedFieldCount + selectedCreatorCount;

  const selectAll = () => {
    const fs = {};
    changeableFields.forEach((f) => (fs[f.field] = true));
    const cs = {};
    changeableCreators.forEach((c) => (cs[String(c.index ?? 0)] = true));
    setFieldSel(fs);
    setCreatorSel(cs);
  };
  const selectNone = () => {
    setFieldSel({});
    setCreatorSel({});
  };

  const handleApply = () => {
    const acceptedFields = {};
    (result?.fields || []).forEach((f) => {
      if (fieldSel[f.field]) acceptedFields[f.field] = f.suggested ?? '';
    });
    const acceptedCreators = (result?.creators || [])
      .filter((c) => creatorSel[String(c.index ?? 0)])
      .map((c) => ({
        firstName: c.suggested?.firstName || '',
        lastName: c.suggested?.lastName || '',
        creatorType: c.suggested?.creatorType || c.current?.creatorType || 'author',
        fieldMode: c.suggested?.fieldMode ?? c.current?.fieldMode ?? 0,
        orderIndex: c.index ?? 0,
      }));
    if (totalSelected === 0) {
      toast.info(t('calibrate.noSelection'));
      return;
    }
    onApply({ fields: acceptedFields, creators: acceptedCreators });
  };

  const accuracyKey = result?.overallAccuracy || 'unknown';
  const accCls = ACCURACY_CLS[accuracyKey] || ACCURACY_CLS.unknown;
  const fieldTotal = result?.fields?.length || 0;
  const creatorTotal = result?.creators?.length || 0;

  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <PanelDialog className="max-w-3xl max-h-[85vh] flex flex-col p-0">
        <header className="dialog-heading px-6 pt-6 pb-3 border-b">
          <GlassDialogTitle className="flex items-center gap-2">
            <Wand2 className="size-5" /> {t('calibrate.title')}
          </GlassDialogTitle>
          <GlassDialogDescription>
            {result ? (
              <>
                {t('calibrate.overallAccuracy')}
                <span className={`ml-1 font-medium ${accCls}`}>
                  {t(`calibrate.confidence.${accuracyKey}`, { defaultValue: accuracyKey })}
                </span>
                <span className="muted">{t('calibrate.comparePdf')}</span>
              </>
            ) : (
              t('calibrate.hint')
            )}
          </GlassDialogDescription>
        </header>

        {loading ? (
          <Progress variant="message" label={t('calibrate.loading')} />
        ) : error ? (
          <ErrorState message={error} />
        ) : result ? (
          <>
            <div className="dialog-toolbar">
              <div>
                {t('calibrate.fieldSummary', {
                  total: fieldTotal,
                  changes: changeableFields.length,
                })}
                {creatorTotal > 0 && (
                  <>
                    {' '}
                    {t('calibrate.creatorSummary', {
                      total: creatorTotal,
                      changes: changeableCreators.length,
                    })}
                  </>
                )}
              </div>
              <ToolbarGroup className="selection-tools" size="sm" aria-label={t('calibrate.title')}>
                <GlassButtonGroupItem onClick={selectAll}>
                  {t('calibrate.selectAll')}
                </GlassButtonGroupItem>
                <GlassButtonGroupItem onClick={selectNone}>
                  {t('calibrate.clear')}
                </GlassButtonGroupItem>
              </ToolbarGroup>
            </div>

            <div className="dialog-scroll">
              <h3 className="dialog-section-title">{t('calibrate.fields')}</h3>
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

              {result.creators && result.creators.length > 0 && (
                <>
                  <h3 className="dialog-section-title mt-5">{t('calibrate.authors')}</h3>
                  <div className="selection-list">
                    {result.creators.map((c, i) => (
                      <CreatorRow
                        key={i}
                        creator={c}
                        checked={!!creatorSel[String(c.index ?? i)]}
                        onToggle={(v) =>
                          setCreatorSel((s) => ({ ...s, [String(c.index ?? i)]: !!v }))
                        }
                      />
                    ))}
                  </div>
                </>
              )}
            </div>

            {debugOpen && result?.debug && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="muted text-[11px]">
                    {t('calibrate.model')}{' '}
                    <span className="font-mono text-[var(--ink)]">{result.debug.model}</span>
                    {t('calibrate.markdownChars', {
                      count: result.debug.markdownChars?.toLocaleString() ?? 0,
                    })}
                  </span>
                </div>
                <DebugBlock
                  label={t('calibrate.systemPrompt')}
                  content={result.debug.systemPrompt}
                  copied={copiedKey === 'system'}
                  onCopy={(text) => copyDebug('system', text)}
                />
                <DebugBlock
                  label={t('calibrate.userPrompt')}
                  content={result.debug.userPrompt}
                  copied={copiedKey === 'user'}
                  onCopy={(text) => copyDebug('user', text)}
                />
                <DebugBlock
                  label={t('calibrate.rawResponse')}
                  content={result.debug.rawResponse}
                  copied={copiedKey === 'raw'}
                  onCopy={(text) => copyDebug('raw', text)}
                />
              </div>
            )}

            <div className="dialog-footerbar">
              <div className="flex items-center gap-2">
                {result?.debug && (
                  <Action
                    size="sm"
                    aria-expanded={debugOpen}
                    onClick={() => setDebugOpen((o) => !o)}
                  >
                    {debugOpen ? (
                      <ChevronDown className="size-3.5" />
                    ) : (
                      <ChevronRight className="size-3.5" />
                    )}
                    {t('calibrate.io')}
                  </Action>
                )}
                <span className="muted text-[11px]">{t('calibrate.applyDraftHint')}</span>
              </div>
              <div className="flex items-center gap-2">
                <Action size="sm" onClick={() => onOpenChange(false)}>
                  {t('common:cancel')}
                </Action>
                <Action primary size="sm" onClick={handleApply} disabled={totalSelected === 0}>
                  <CheckCircle2 className="size-3.5" />
                  {t('calibrate.applyDraft', { count: totalSelected })}
                </Action>
              </div>
            </div>
          </>
        ) : (
          <EmptyState title={t('calibrate.noResult')} />
        )}
      </PanelDialog>
    </GlassDialog>
  );
});
