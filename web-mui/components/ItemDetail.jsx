import { overlayGlass } from '@/components/glass/materials';
import { InlineAction, ToolbarGroup, GlassButtonGroupItem } from '@/components/glass/toolbar';
import { Status, Progress, EmptyState, ErrorState, Notice } from '@/components/glass/data';
import { Action, OptionsMenu, NoteField, GlassInput } from '@/components/glass/actions';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import {
  GlassDialog,
  GlassDialogContent,
  GlassDialogClose,
  GlassDialogTitle,
  GlassDialogDescription,
  GlassDialogFooter,
} from '@/components/liquid-glass/glass-dialog';
import { GlassTabs } from '@/components/liquid-glass/glass-tabs';
import { toast } from '@/components/liquid-glass/glass-toast';
import { CitationExport } from './CitationExport';
import { memo, Suspense, lazy, useEffect, useState, useId } from 'react';
import { CollectionAdder } from '@/components/LibraryWorkbench';
import { Link } from '@/lib/router';
import { usePageActions } from './page-actions';
import { useTranslation } from 'react-i18next';
import {
  Ellipsis,
  Trash2,
  FileText,
  Plus,
  X,
  ExternalLink,
  BookOpen,
  ChevronUp,
  ChevronDown,
  Sparkles,
  Loader2,
  Wand2,
  Braces,
  Globe,
} from 'lucide-react';
import { api } from '@/api/client';
import { useAsync } from '@/hooks/useAsync';
import { useFulltext } from '@/hooks/useFulltext';
import {
  ITEM_TYPES,
  ITEM_TYPE_LABELS,
  itemTitle,
  ALLOWED_PUBLICATION_TITLES,
  UNFILED,
} from '@/lib/items';
import { CalibratePanel } from './CalibratePanel';
import { CrossrefPanel } from './CrossrefPanel';
import { ItemPublicCard } from './ItemPublicCard';
import { useAuth } from '@/contexts/AuthContext';

const FullTextView = lazy(() =>
  import('./FullTextView').then((m) => ({ default: m.FullTextView })),
);

// Field definitions by type. The union of all sections for each type MUST
// match the DB schema (src/db/seed.js ITEM_TYPES[].fields) so that every
// field the AI calibration can touch is editable here. Fields that don't fit
// a semantic section go into "other".
const FIELDS_BY_TYPE = {
  journalArticle: {
    basic: ['title', 'date', 'shortTitle'],
    publication: ['publicationTitle', 'volume', 'issue', 'pages'],
    identifiers: ['DOI', 'ISSN', 'url'],
    abstract: ['abstractNote'],
    other: ['language', 'rights', 'libraryCatalog', 'archive', 'archiveLocation', 'extra'],
  },
  preprint: {
    basic: ['title', 'date'],
    publication: ['repository'],
    identifiers: ['DOI', 'arXivID', 'url'],
    abstract: ['abstractNote'],
    other: ['language', 'rights', 'extra'],
  },
  book: {
    basic: ['title', 'date', 'edition', 'shortTitle'],
    publication: ['publisher', 'place', 'series', 'seriesNumber', 'volume', 'numPages'],
    identifiers: ['ISBN', 'url'],
    abstract: ['abstractNote'],
    other: ['language', 'rights', 'callNumber', 'libraryCatalog', 'extra'],
  },
  bookSection: {
    basic: ['title', 'date', 'bookTitle', 'edition', 'shortTitle'],
    publication: ['publisher', 'place', 'series', 'seriesNumber', 'volume', 'pages'],
    identifiers: ['ISBN', 'url'],
    abstract: ['abstractNote'],
    other: ['language', 'rights', 'extra'],
  },
  conferencePaper: {
    basic: ['title', 'date', 'conferenceName', 'shortTitle'],
    publication: ['proceedingsTitle', 'place', 'publisher', 'pages'],
    identifiers: ['DOI', 'ISBN', 'url'],
    abstract: ['abstractNote'],
    other: ['language', 'rights', 'extra'],
  },
  thesis: {
    basic: ['title', 'date', 'thesisType', 'shortTitle'],
    publication: ['university', 'place', 'numPages'],
    identifiers: ['url'],
    abstract: ['abstractNote'],
    other: ['language', 'rights', 'extra'],
  },
  report: {
    basic: ['title', 'date', 'reportType', 'reportNumber', 'shortTitle'],
    publication: ['publisher', 'place', 'series', 'pages'],
    identifiers: ['url'],
    abstract: ['abstractNote'],
    other: ['language', 'rights', 'extra'],
  },
  document: {
    basic: ['title', 'date'],
    publication: ['publisher', 'numPages', 'pages'],
    identifiers: ['DOI', 'ISBN', 'url'],
    abstract: ['abstractNote'],
    other: ['language', 'rights', 'extra'],
  },
};

const CREATOR_TYPES = ['author', 'editor', 'translator', 'contributor'];

// Fields that should span the full row in the two-column grid (long content).
const FULL_WIDTH_FIELDS = new Set([
  'title',
  'abstractNote',
  'extra',
  'url',
  'publicationTitle',
  'bookTitle',
  'conferenceName',
  'proceedingsTitle',
  'publisher',
  'university',
  'repository',
  'place',
  'series',
]);

// Derive an external jump URL for identifier fields (DOI / url). Returns null
// for fields that have no meaningful external target.
function fieldHref(name, value) {
  const v = (value || '').trim();
  if (!v) return null;
  if (name === 'DOI') return `https://doi.org/${v}`;
  if (name === 'url' && /^https?:\/\//i.test(v)) return v;
  return null;
}

function MetadataInput({ href, linkLabel, ...props }) {
  return (
    <GlassInput
      clearable={false}
      className="editor-input"
      size="lg"
      end={
        href && (
          <a href={href} target="_blank" rel="noreferrer" aria-label={linkLabel} title={linkLabel}>
            <ExternalLink size={16} />
          </a>
        )
      }
      {...props}
    />
  );
}

const Field = memo(function Field({ name, value, onChange, multiline, readOnly }) {
  const { t } = useTranslation('item');
  const id = useId();
  return (
    <div className={FULL_WIDTH_FIELDS.has(name) ? 'col-span-2' : ''}>
      <label htmlFor={id}>{t(`field.${name}`, { defaultValue: name })}</label>
      <div className="field-control">
        {multiline ? (
          <NoteField
            id={id}
            value={value || ''}
            onChange={(e) => onChange(e.target.value)}
            readOnly={readOnly}
          />
        ) : (
          <MetadataInput
            id={id}
            href={fieldHref(name, value)}
            linkLabel={t('detail.jump')}
            value={value || ''}
            onValueChange={onChange}
            readOnly={readOnly}
          />
        )}
      </div>
    </div>
  );
});

const Section = memo(function Section({ title, action, children }) {
  return (
    <section className="editor-section">
      <div className="editor-section-heading">
        <h3 className="editor-section-title">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
});

export const ItemDetail = memo(function ItemDetail({
  itemKey,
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
  } = useAsync((signal) => api.getItem(itemKey, { signal }), [itemKey]);
  const { data: attachments } = useAsync(
    (signal) => api.getItemAttachments(itemKey, { signal }),
    [itemKey],
  );
  const fulltext = useFulltext(itemKey);

  const doiId = useId();
  const { setDirty: setPageDirty } = usePageActions();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [creatorsDraft, setCreatorsDraft] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState('detail');
  const [activePdfKey, setActivePdfKey] = useState(null);
  const [exportFormat, openExport] = useState(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [parseBusy, setParseBusy] = useState(false);
  const [calibrateOpen, setCalibrateOpen] = useState(false);
  const [calibrateLoading, setCalibrateLoading] = useState(false);
  const [calibrateResult, setCalibrateResult] = useState(null);
  const [calibrateError, setCalibrateError] = useState(null);
  const [crossrefOpen, setCrossrefOpen] = useState(false);
  const [crossrefLoading, setCrossrefLoading] = useState(false);
  const [crossrefResult, setCrossrefResult] = useState(null);
  const [crossrefError, setCrossrefError] = useState(null);
  const [signedPdfUrl, setSignedPdfUrl] = useState(null);

  useEffect(() => {
    if (!item) return;
    // AIS Basket: journalArticle without DOI can only sit under UNFILED.
    // Normalize in the draft on load so the UI is correct, but do NOT mark
    // dirty — otherwise opening many unfiled items traps the panel behind
    // "未保存的修改" and blocks switching/closing.
    const fields = { ...item.fields };
    if (item.itemType === 'journalArticle' && !fields.DOI && fields.publicationTitle !== UNFILED) {
      fields.publicationTitle = UNFILED;
    }
    setDraft({ fields, itemType: item.itemType });
    setCreatorsDraft(item.creators || []);
    setDirty(false);
    setTab('detail');
  }, [item]);

  useEffect(() => {
    const pdfs = (attachments || []).filter((a) => (a.contentType || '').includes('pdf'));
    setActivePdfKey(pdfs[0]?.key || null);
  }, [attachments]);

  useEffect(() => {
    onDirtyChange?.(canEdit ? dirty : false);
  }, [dirty, canEdit, onDirtyChange]);

  useEffect(() => {
    if (!dirty || !canEdit) return;
    setPageDirty(true);
    const handler = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => {
      setPageDirty(false);
      window.removeEventListener('beforeunload', handler);
    };
  }, [dirty, canEdit, setPageDirty]);

  const pdfAttachments = (attachments || []).filter((a) => (a.contentType || '').includes('pdf'));

  useEffect(() => {
    if (tab !== 'pdf' || !activePdfKey || !itemKey || !canEdit) {
      setSignedPdfUrl(null);
      return undefined;
    }
    let cancelled = false;
    api
      .getItemPdfUrl(itemKey, { attachment: activePdfKey })
      .then((result) => {
        if (!cancelled) setSignedPdfUrl(result.absoluteUrl || result.url || null);
      })
      .catch(() => {
        if (!cancelled) setSignedPdfUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, activePdfKey, itemKey, canEdit]);

  const openSignedPdf = async () => {
    if (!itemKey || !activePdfKey) return;
    try {
      const result = await api.getItemPdfUrl(itemKey, { attachment: activePdfKey });
      const url = result.absoluteUrl || result.url;
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      toast.error(t('common:loadFailed', { message: err.message }));
    }
  };

  if (!ready || loading) {
    return <Progress />;
  }
  if (error)
    return (
      <ErrorState message={t('common:loadFailed', { message: error.message })} onRetry={refresh} />
    );
  if (!item || !draft) return null;

  const setField = (name, value) => {
    if (!canEdit) return;
    setDraft((d) => {
      const fields = { ...d.fields, [name]: value };
      // Clearing DOI on a journalArticle must drop it back to UNFILED.
      if (
        d.itemType === 'journalArticle' &&
        name === 'DOI' &&
        !value &&
        fields.publicationTitle !== UNFILED
      ) {
        fields.publicationTitle = UNFILED;
      }
      return { ...d, fields };
    });
    setDirty(true);
  };
  const setItemType = (value) => {
    if (!canEdit) return;
    setDraft((d) => {
      const fields = { ...d.fields };
      if (value === 'journalArticle' && !fields.DOI && fields.publicationTitle !== UNFILED) {
        fields.publicationTitle = UNFILED;
      }
      return { ...d, itemType: value, fields };
    });
    setDirty(true);
  };
  const setCreator = (idx, patch) => {
    if (!canEdit) return;
    setCreatorsDraft((list) => list.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
    setDirty(true);
  };
  const addCreator = () => {
    if (!canEdit) return;
    setCreatorsDraft((list) => [
      ...list,
      { firstName: '', lastName: '', creatorType: 'author', fieldMode: 0 },
    ]);
    setDirty(true);
  };
  const removeCreator = (idx) => {
    if (!canEdit) return;
    setCreatorsDraft((list) => list.filter((_, i) => i !== idx));
    setDirty(true);
  };
  const moveCreator = (idx, dir) => {
    if (!canEdit) return;
    const newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= creatorsDraft.length) return;
    const arr = [...creatorsDraft];
    [arr[idx], arr[newIdx]] = [arr[newIdx], arr[idx]];
    setCreatorsDraft(arr);
    setDirty(true);
  };

  const save = async () => {
    if (!canEdit) return;
    try {
      const fieldsPayload = {};
      for (const [k, v] of Object.entries(draft.fields)) {
        if (v === '' || v == null) fieldsPayload[k] = null;
        else fieldsPayload[k] = v;
      }
      await api.updateItem(item.key, {
        itemType: draft.itemType,
        fields: fieldsPayload,
        creators: creatorsDraft.map((c, i) => ({ ...c, orderIndex: i })),
      });
      toast.success(t('detail.saved'));
      setDirty(false);
      refresh();
      onChanged();
    } catch (err) {
      toast.error(t('detail.saveFailed', { message: err.message }));
    }
  };

  const revert = () => {
    if (!item || !canEdit) return;
    setDraft({ fields: { ...item.fields }, itemType: item.itemType });
    setCreatorsDraft(item.creators || []);
    setDirty(false);
    toast.info(t('detail.reverted'));
  };

  const del = async () => {
    if (!canEdit) return;
    try {
      await api.deleteItem(item.key);
      onDeleted();
    } catch (err) {
      toast.error(t('detail.deleteFailed', { message: err.message }));
    }
  };

  const fields = FIELDS_BY_TYPE[draft.itemType] || FIELDS_BY_TYPE.document;
  // journalArticle without a DOI is locked to UNFILED ("待归档") (see the effect above).
  const doiMissing = draft.itemType === 'journalArticle' && !draft.fields?.DOI;

  const openPreview = (attKey) => {
    setActivePdfKey(attKey);
    setTab('pdf');
  };

  const { state: fulltextState, active: fulltextActive, refresh: refreshFulltext } = fulltext;
  const triggerParse = async () => {
    if (!canEdit || parseBusy || fulltextActive) return;
    setParseBusy(true);
    const force = fulltextState === 'done' || fulltextState === 'failed';
    try {
      await api.parseFulltext(itemKey, { force });
      toast.success(t('fulltext.submitted'));
      setTab('fulltext');
      refreshFulltext();
    } catch (err) {
      toast.error(t('fulltext.submitFailed', { message: err.message }));
    } finally {
      setParseBusy(false);
    }
  };

  const triggerCalibrate = async () => {
    if (!canEdit || calibrateLoading) return;
    if (fulltextState !== 'done') {
      toast.warning(t('detail.parseBeforeCalibrate'));
      setTab('fulltext');
      return;
    }
    setCalibrateOpen(true);
    setCalibrateLoading(true);
    setCalibrateError(null);
    setCalibrateResult(null);
    try {
      const res = await api.calibrateItem(itemKey);
      setCalibrateResult(res);
    } catch (err) {
      setCalibrateError(err.message);
    } finally {
      setCalibrateLoading(false);
    }
  };

  const applyCalibration = ({ fields, creators }) => {
    if (!draft || !canEdit) return;
    const newFields = { ...draft.fields };
    let fieldCount = 0;
    for (const [k, v] of Object.entries(fields)) {
      newFields[k] = v === '' ? null : v;
      fieldCount++;
    }
    setDraft({ ...draft, fields: newFields });
    // Merge accepted creators into the existing creatorsDraft by orderIndex.
    if (creators && creators.length > 0) {
      const merged = [...creatorsDraft];
      for (const c of creators) {
        const idx = typeof c.orderIndex === 'number' ? c.orderIndex : -1;
        if (idx >= 0 && idx < merged.length) {
          merged[idx] = { ...merged[idx], ...c };
        } else {
          merged.push(c);
        }
      }
      setCreatorsDraft(merged);
    }
    setDirty(true);
    setCalibrateOpen(false);
    setTab('detail');
    const parts = [t('detail.fieldCount', { count: fieldCount })];
    if (creators?.length) parts.push(t('detail.creatorCount', { count: creators.length }));
    toast.success(t('detail.appliedDraft', { parts: parts.join('，') }));
  };

  const triggerCrossref = async () => {
    if (!canEdit || crossrefLoading) return;
    const doi = (draft?.fields?.DOI || '').trim();
    if (!doi) {
      toast.warning(t('detail.fillDoiFirst'));
      return;
    }
    setCrossrefOpen(true);
    setCrossrefLoading(true);
    setCrossrefError(null);
    setCrossrefResult(null);
    try {
      // Compare against the current draft (may include unsaved DOI/fields).
      const res = await api.enrichFromCrossref(itemKey, {
        doi,
        fields: draft.fields,
        creators: creatorsDraft,
        itemType: draft.itemType,
      });
      setCrossrefResult(res);
    } catch (err) {
      setCrossrefError(err.message);
    } finally {
      setCrossrefLoading(false);
    }
  };

  const applyCrossref = ({ fields, creators, itemType }) => {
    if (!draft || !canEdit) return;
    const newFields = { ...draft.fields };
    let fieldCount = 0;
    for (const [k, v] of Object.entries(fields || {})) {
      newFields[k] = v === '' ? null : v;
      fieldCount++;
    }
    // AIS Basket: if CrossRef filled a real journal but DOI is present, keep it.
    // If somehow DOI missing after apply, force UNFILED.
    if (!newFields.DOI && draft.itemType === 'journalArticle') {
      newFields.publicationTitle = UNFILED;
    }
    const nextType = itemType || draft.itemType;
    setDraft({ fields: newFields, itemType: nextType });
    if (creators) {
      setCreatorsDraft(creators);
    }
    setDirty(true);
    setCrossrefOpen(false);
    setTab('detail');
    const parts = [];
    if (fieldCount) parts.push(t('detail.fieldCount', { count: fieldCount }));
    if (creators) parts.push(t('detail.creatorCount', { count: creators.length }));
    if (itemType) parts.push(t('detail.typePart'));
    toast.success(t('detail.appliedDraft', { parts: parts.join('，') || t('detail.noChanges') }));
  };

  if (!canEdit || !editing)
    return (
      <>
        <ItemPublicCard
          item={item}
          fulltext={fulltext}
          initialAbstractOpen={initialAbstractOpen}
          onOpenPdf={isAuthenticated && activePdfKey ? openSignedPdf : null}
          onEdit={canEdit ? () => setEditing(true) : null}
          onExport={openExport}
        />
        <CitationExport itemKey={itemKey} format={exportFormat} onChange={openExport} />
      </>
    );

  const parseTitle = fulltextActive
    ? t('fulltext.titleActive')
    : fulltextState === 'done'
      ? t('fulltext.titleReparse')
      : fulltextState === 'failed'
        ? t('fulltext.reparse')
        : t('fulltext.titleParse');

  return (
    <div className="flex h-full flex-col">
      {/* Dirty indicator bar */}
      {canEdit && dirty && (
        <Notice tone="warning" className="editor-dirty">
          {t('common:unsavedChanges')}
        </Notice>
      )}

      {/* Header with actions */}
      <div className="editor-header">
        <div className="editor-heading">
          <div className="editor-title" title={itemTitle(item)}>
            {itemTitle(item)}
          </div>
          <div className="editor-subtitle">{ITEM_TYPE_LABELS[item.itemType] || item.itemType}</div>
        </div>
        <div className="editor-actions">
          <ToolbarGroup aria-label={t('common:preview')} size="sm">
            <GlassButtonGroupItem disabled={dirty} onClick={() => setEditing(false)}>
              {t('common:preview')}
            </GlassButtonGroupItem>
            {!dirty && (
              <GlassButtonGroupItem
                asChild
                className="tool-icon"
                aria-label={t('detail.openDedicated')}
                title={t('detail.openDedicated')}
              >
                <Link to={`/items/${itemKey}`}>
                  <BookOpen />
                </Link>
              </GlassButtonGroupItem>
            )}
          </ToolbarGroup>
          <CollectionAdder key={itemKey} itemKey={itemKey} />
          <OptionsMenu
            label={t('common:moreActions')}
            icon={<Ellipsis size={17} />}
            items={[
              ...(pdfAttachments.length
                ? [
                    {
                      label: parseTitle,
                      icon: <Sparkles />,
                      disabled: parseBusy || fulltextActive,
                      onSelect: triggerParse,
                    },
                    {
                      label: t(
                        fulltextState === 'done'
                          ? 'fulltext.titleCalibrate'
                          : 'fulltext.titleCalibrateNeed',
                      ),
                      icon: <Wand2 />,
                      disabled: calibrateLoading || fulltextState !== 'done',
                      onSelect: triggerCalibrate,
                    },
                  ]
                : []),
              'separator',
              {
                label: t('common:cite'),
                icon: <Braces />,
                onSelect: () => openExport('bibtex'),
              },
              'separator',
              {
                label: t('common:delete'),
                icon: <Trash2 />,
                destructive: true,
                onSelect: () => setDeleteOpen(true),
              },
            ]}
          />
          {dirty && (
            <Action compact size="sm" onClick={revert} title={t('common:cancel')}>
              <X />
            </Action>
          )}
          <Action primary size="sm" onClick={save} disabled={!dirty}>
            {t('common:save')}
          </Action>
        </div>
      </div>

      <div className="switcher tab">
        <div className="segments">
          <GlassTabs
            aria-label={t('detail.tabDetail')}
            value={tab}
            onValueChange={setTab}
            options={[
              { value: 'detail', label: t('detail.tabDetail') },
              ...(pdfAttachments.length
                ? [
                    { value: 'pdf', label: t('detail.tabPdf') },
                    { value: 'fulltext', label: t('detail.tabFulltext') },
                  ]
                : []),
            ]}
          />
        </div>

        {tab === 'detail' && (
          <section className="editor-tab-content">
            <div className="h-full">
              <div className="editor-form">
                {/* Basic info */}
                <Section title={t('detail.basic')}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2">
                    <div className="col-span-2">
                      <label>{t('detail.type')}</label>
                      <GlassSelect
                        className="picker"
                        label={t('detail.type')}
                        options={ITEM_TYPES.map((type) => ({
                          value: type,
                          label: ITEM_TYPE_LABELS[type] || type,
                        }))}
                        value={draft.itemType}
                        onValueChange={setItemType}
                        disabled={!canEdit}
                      />
                    </div>
                    {fields.basic?.map((name) => (
                      <Field
                        key={name}
                        name={name}
                        value={draft.fields[name]}
                        onChange={(v) => setField(name, v)}
                        readOnly={!canEdit}
                      />
                    ))}
                  </div>
                </Section>

                {fields.publication && fields.publication.length > 0 && (
                  <Section title={t('detail.publication')}>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2">
                      {fields.publication.map((name) =>
                        name === 'publicationTitle' ? (
                          <div key={name} className="col-span-2">
                            <label>{t('detail.journal')}</label>
                            <GlassSelect
                              className="picker"
                              label={t('detail.journal')}
                              options={ALLOWED_PUBLICATION_TITLES.map((journal) => ({
                                value: journal,
                                label: journal === UNFILED ? t('common:unfiled') : journal,
                              }))}
                              value={draft.fields.publicationTitle || ''}
                              onValueChange={(v) => setField('publicationTitle', v)}
                              disabled={doiMissing || !canEdit}
                              placeholder={
                                doiMissing ? t('common:unfiled') : t('detail.selectJournal')
                              }
                            />
                            {doiMissing && (
                              <p className="field-note field-note--warning">
                                {t('detail.doiMissingUnfiled')}
                              </p>
                            )}
                          </div>
                        ) : (
                          <Field
                            key={name}
                            name={name}
                            value={draft.fields[name]}
                            onChange={(v) => setField(name, v)}
                            readOnly={!canEdit}
                          />
                        ),
                      )}
                    </div>
                  </Section>
                )}

                {fields.identifiers && fields.identifiers.length > 0 && (
                  <Section title={t('detail.identifiers')}>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2">
                      {fields.identifiers.map((name) =>
                        name === 'DOI' ? (
                          <div key={name} className="col-span-2">
                            <label htmlFor={doiId}>
                              {t(`field.${name}`, { defaultValue: name })}
                            </label>
                            <div className="doi-row">
                              <MetadataInput
                                id={doiId}
                                href={fieldHref('DOI', draft.fields.DOI)}
                                linkLabel={t('detail.jumpDoi')}
                                value={draft.fields.DOI || ''}
                                onValueChange={(nextValue) => setField('DOI', nextValue)}
                                readOnly={!canEdit}
                              />
                              {canEdit && (
                                <Action
                                  size="lg"
                                  className="doi-lookup"
                                  onClick={triggerCrossref}
                                  disabled={crossrefLoading || !(draft.fields.DOI || '').trim()}
                                  title={t('crossref.resolveTitle')}
                                >
                                  {crossrefLoading ? (
                                    <Loader2 className="size-3.5 animate-spin" />
                                  ) : (
                                    <Globe className="size-3.5" />
                                  )}
                                  <span>CrossRef</span>
                                </Action>
                              )}
                            </div>
                          </div>
                        ) : (
                          <Field
                            key={name}
                            name={name}
                            value={draft.fields[name]}
                            onChange={(v) => setField(name, v)}
                            readOnly={!canEdit}
                          />
                        ),
                      )}
                    </div>
                  </Section>
                )}

                {fields.abstract && fields.abstract.includes('abstractNote') && (
                  <Section title={t('detail.abstract')}>
                    <Field
                      name="abstractNote"
                      value={draft.fields.abstractNote}
                      onChange={(v) => setField('abstractNote', v)}
                      multiline
                      readOnly={!canEdit}
                    />
                  </Section>
                )}

                {/* Creators */}
                <Section
                  title={t('detail.authors')}
                  action={
                    canEdit ? (
                      <Action size="sm" onClick={addCreator}>
                        <Plus className="size-3.5" /> {t('detail.addAuthor')}
                      </Action>
                    ) : null
                  }
                >
                  <div className="space-y-2">
                    {creatorsDraft.map((c, idx) => (
                      <div key={idx} className="creator-row">
                        <div className="grid min-w-0 flex-1 grid-cols-2 gap-2">
                          <MetadataInput
                            placeholder={t('detail.lastName')}
                            aria-label={`${t('calibrate.authorN', { n: idx + 1 })} · ${t('detail.lastName')}`}
                            value={c.lastName || ''}
                            onValueChange={(nextValue) =>
                              setCreator(idx, { lastName: nextValue, fieldMode: 0 })
                            }
                            readOnly={!canEdit}
                          />
                          <MetadataInput
                            placeholder={t('detail.firstName')}
                            aria-label={`${t('calibrate.authorN', { n: idx + 1 })} · ${t('detail.firstName')}`}
                            value={c.firstName || ''}
                            onValueChange={(nextValue) =>
                              setCreator(idx, { firstName: nextValue, fieldMode: 0 })
                            }
                            readOnly={!canEdit}
                          />
                          <div className="col-span-2">
                            <GlassSelect
                              className="picker"
                              label={t('detail.authors')}
                              options={CREATOR_TYPES.map((role) => ({ value: role, label: role }))}
                              value={c.creatorType || 'author'}
                              onValueChange={(v) => setCreator(idx, { creatorType: v })}
                              disabled={!canEdit}
                            />
                          </div>
                        </div>
                        <ToolbarGroup
                          orientation="vertical"
                          size="sm"
                          className="creator-tools"
                          aria-label={t('calibrate.authorN', { n: idx + 1 })}
                        >
                          <GlassButtonGroupItem
                            onClick={() => moveCreator(idx, -1)}
                            disabled={idx === 0 || !canEdit}
                            className="tool-icon"
                            aria-label={t('detail.moveUp')}
                            title={t('detail.moveUp')}
                          >
                            <ChevronUp className="size-3" />
                          </GlassButtonGroupItem>
                          <GlassButtonGroupItem
                            onClick={() => moveCreator(idx, 1)}
                            disabled={idx === creatorsDraft.length - 1 || !canEdit}
                            className="tool-icon"
                            aria-label={t('detail.moveDown')}
                            title={t('detail.moveDown')}
                          >
                            <ChevronDown className="size-3" />
                          </GlassButtonGroupItem>
                          <GlassButtonGroupItem
                            onClick={() => removeCreator(idx)}
                            disabled={!canEdit}
                            className="tool-icon"
                            aria-label={t('common:delete')}
                            title={t('common:delete')}
                          >
                            <X className="size-3" />
                          </GlassButtonGroupItem>
                        </ToolbarGroup>
                      </div>
                    ))}
                    {creatorsDraft.length === 0 && <Notice>{t('detail.noAuthors')}</Notice>}
                  </div>
                </Section>

                {fields.other && fields.other.length > 0 && (
                  <Section title={t('detail.other')}>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2">
                      {fields.other.map((name) => (
                        <Field
                          key={name}
                          name={name}
                          value={draft.fields[name]}
                          onChange={(v) => setField(name, v)}
                          multiline={name === 'extra'}
                          readOnly={!canEdit}
                        />
                      ))}
                    </div>
                  </Section>
                )}

                {/* Attachments */}
                <Section title={t('detail.attachments')}>
                  <div className="attachment-list">
                    {(attachments || []).map((a) => {
                      const isPdf = (a.contentType || '').includes('pdf');
                      const filename = a.path ? a.path.split('/').pop() : a.key;
                      return (
                        <InlineAction
                          key={a.key}
                          onClick={() => (isPdf ? openPreview(a.key) : undefined)}
                          disabled={!isPdf}
                          className="attachment-row"
                          title={filename}
                        >
                          <FileText className="size-4 shrink-0" />
                          <span className="attachment-name">{filename}</span>
                          <Status variant="secondary">{a.contentType || 'file'}</Status>
                          {isPdf && <ExternalLink className="size-3" />}
                        </InlineAction>
                      );
                    })}
                    {(attachments || []).length === 0 && (
                      <Notice>{t('detail.noAttachments')}</Notice>
                    )}
                  </div>
                </Section>
              </div>
            </div>
          </section>
        )}

        {pdfAttachments.length > 0 && tab === 'pdf' && (
          <section className="pdf-tab">
            <div className="pdf-layout">
              <div className="pdf-toolbar">
                <label>PDF</label>
                <GlassSelect
                  className="picker"
                  label={'PDF'}
                  options={pdfAttachments.map((pdf) => ({
                    value: pdf.key,
                    label: pdf.path?.split('/').pop() || pdf.key,
                  }))}
                  value={activePdfKey || ''}
                  onValueChange={setActivePdfKey}
                />
                {activePdfKey ? (
                  <Action size="lg" onClick={openSignedPdf} className="pdf-new-window">
                    <ExternalLink className="size-3" /> {t('detail.newWindow')}
                  </Action>
                ) : null}
              </div>
              {signedPdfUrl ? (
                <iframe
                  key={signedPdfUrl}
                  src={signedPdfUrl}
                  title="PDF preview"
                  className="pdf-frame"
                />
              ) : (
                <EmptyState icon={FileText} title={t('detail.noPdfPreview')} />
              )}
            </div>
          </section>
        )}

        {pdfAttachments.length > 0 && tab === 'fulltext' && (
          <section className="fulltext-tab">
            <Suspense fallback={<Progress variant="message" className="flex-1" />}>
              <FullTextView itemKey={item.key} fulltext={fulltext} />
            </Suspense>
          </section>
        )}
      </div>

      <CitationExport itemKey={itemKey} format={exportFormat} onChange={openExport} />

      <GlassDialog alert open={canEdit && deleteOpen} onOpenChange={setDeleteOpen}>
        <GlassDialogContent {...overlayGlass}>
          <header>
            <GlassDialogTitle>{t('detail.deleteTitle')}</GlassDialogTitle>
            <GlassDialogDescription>{t('detail.deleteDesc')}</GlassDialogDescription>
          </header>
          <GlassDialogFooter>
            <GlassDialogClose>{t('common:cancel')}</GlassDialogClose>
            <GlassDialogClose variant="destructive" onClick={del}>
              {t('common:delete')}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      <CalibratePanel
        open={canEdit && calibrateOpen}
        onOpenChange={setCalibrateOpen}
        result={calibrateResult}
        loading={calibrateLoading}
        error={calibrateError}
        onApply={applyCalibration}
      />

      <CrossrefPanel
        open={canEdit && crossrefOpen}
        onOpenChange={setCrossrefOpen}
        result={crossrefResult}
        loading={crossrefLoading}
        error={crossrefError}
        onApply={applyCrossref}
      />
    </div>
  );
});
