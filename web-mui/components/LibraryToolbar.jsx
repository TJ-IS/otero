import { overlayGlass } from '@/components/glass/materials';
import {
  GlassPopover,
  GlassPopoverTrigger,
  GlassPopoverContent,
  GlassPopoverTitle,
} from './liquid-glass/glass-popover';
import { PageActions } from './page-actions';
import { Action, GlassInput, QueryField, OptionsMenu } from '@/components/glass/actions';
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
import { GlassSlideToConfirm } from '@/components/liquid-glass/glass-slide-to-confirm';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useIsMobile } from '@/hooks/useMediaQuery';
import { useNavigate } from '@/lib/router';
import { useTranslation } from 'react-i18next';
import {
  RefreshCw,
  X,
  ListChecks,
  Sparkles,
  List as ListIcon,
  Table2,
  ListFilter,
  Ellipsis,
} from 'lucide-react';
import { api } from '@/api/client';
import { UNFILED, filterTitle } from '@/lib/items';
import { MineruTaskLog } from './MineruTaskLog';
import { useAuth } from '../contexts/AuthContext';
import { useAsync } from '@/hooks/useAsync';

function displayJournalName(name, t) {
  return name === UNFILED ? t('unfiled', { ns: 'common' }) : name;
}

const JournalPicker = memo(function JournalPicker({ locked, filter, onFilterChange, version }) {
  const { t } = useTranslation(['library', 'common']);
  const { canEdit } = useAuth();
  const { data: journals } = useAsync((signal) => api.listJournals({ signal }), [version, canEdit]);
  const current = filter?.journal || '';
  const items = [
    { value: '', label: t('journals.all') },
    ...(journals || []).map((journal) => ({
      value: journal.name,
      label: `${displayJournalName(journal.name, t)} · ${journal.itemCount}`,
    })),
  ];

  return (
    <GlassSelect
      disabled={locked}
      className="picker library-journal"
      label={t('journals.heading')}
      value={current}
      options={items}
      onValueChange={(value) =>
        onFilterChange({ type: null, journal: value || null, collection: null })
      }
    />
  );
});

function LibraryFilters({ filter, onFilterChange, locked, journalsVersion }) {
  const { t } = useTranslation(['library', 'common']);
  const [open, setOpen] = useState(false);
  const [journal, setJournal] = useState(null);
  const [year, setYear] = useState('');
  const [resources, setResources] = useState({});
  const valid = !year || (/^\d{4}$/.test(year) && Number(year) >= 1500 && Number(year) <= 2099);
  function apply(next) {
    onFilterChange({ ...next, ...(next.journal ? { collection: null } : {}) });
    setOpen(false);
  }
  return (
    <GlassPopover
      open={open}
      tempo="quick"
      onOpenChange={(next) => {
        if (next) {
          setJournal(filter.journal);
          setYear(String(filter.year || ''));
          setResources({
            hasPdf: filter.hasPdf,
            hasFullText: filter.hasFullText,
            yearStatus: filter.yearStatus,
          });
        }
        setOpen(next);
      }}
    >
      <GlassPopoverTrigger
        disabled={locked}
        className="filter-trigger"
        aria-label={t('common:filters')}
        title={t('common:filters')}
      >
        <ListFilter size={18} />
      </GlassPopoverTrigger>
      <GlassPopoverContent className="library-filters" over="edge" align="end" sideOffset={8}>
        <GlassPopoverTitle>{t('common:filters')}</GlassPopoverTitle>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) apply({ journal, year: year ? Number(year) : null, ...resources });
          }}
        >
          <div className="form-field">
            <span>{t('table.journal')}</span>
            <JournalPicker
              locked={locked}
              filter={{ journal }}
              onFilterChange={(next) => setJournal(next.journal)}
              version={journalsVersion}
            />
          </div>
          <div className="form-field">
            <label htmlFor="library-year">{t('table.year')}</label>
            <GlassInput
              id="library-year"
              size="lg"
              inputMode="numeric"
              placeholder="1500 – 2099"
              maxLength={4}
              value={year}
              onValueChange={(value) => {
                setYear(value);
                if (value) setResources((r) => ({ ...r, yearStatus: null }));
              }}
              aria-invalid={!valid}
            />
          </div>
          {['hasPdf', 'hasFullText', 'yearStatus'].map((field) => {
            const label = t(`resources.${field}.label`);
            const choices = field === 'yearStatus' ? ['missing', 'invalid'] : ['1', '0'];
            return (
              <div className="form-field" key={field}>
                <span>{label}</span>
                <GlassSelect
                  className="picker"
                  label={label}
                  value={resources[field] || ''}
                  options={[
                    { value: '', label: t('resources.any') },
                    ...choices.map((value) => ({ value, label: t(`resources.${field}.${value}`) })),
                  ]}
                  onValueChange={(value) => {
                    setResources((previous) => ({ ...previous, [field]: value || null }));
                    if (field === 'yearStatus' && value) setYear('');
                  }}
                />
              </div>
            );
          })}
          <div className="dialog-footer">
            <Action
              type="button"
              size="sm"
              onClick={() =>
                apply({
                  journal: null,
                  year: null,
                  collection: null,
                  hasPdf: null,
                  hasFullText: null,
                  yearStatus: null,
                })
              }
            >
              {t('common:reset')}
            </Action>
            <Action primary size="sm" type="submit" disabled={!valid || locked}>
              {t('common:apply')}
            </Action>
          </div>
        </form>
      </GlassPopoverContent>
    </GlassPopover>
  );
}

export const LibraryToolbar = memo(function LibraryToolbar({
  locked,
  filter,
  onImported,
  refreshItems,
  onSearch,
  onFilterChange,
  journalsVersion,
  fileInputRef: externalRef,
  onSelectItem,
  total,
  loading,
  tools,
  viewMode,
  onViewModeChange,
  canUseTable,
}) {
  const { t } = useTranslation(['library', 'common']);
  const internalRef = useRef(null);
  const fileInput = externalRef || internalRef;
  const [searchValue, setSearchValue] = useState(filter?.search || '');
  const [composing, setComposing] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const isMobile = useIsMobile();
  const [submitted, setSubmitted] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [batchParsing, setBatchParsing] = useState(false);
  const navigate = useNavigate();
  const { canEdit } = useAuth();
  const title = filterTitle(filter, undefined, t);

  useEffect(() => {
    if (!canEdit) {
      setLogOpen(false);
      setConfirming(false);
    }
  }, [canEdit]);

  useEffect(() => {
    if (composing || locked || searchValue === (filter?.search || '')) return;
    const timer = setTimeout(() => {
      onSearch(searchValue);
    }, 300);
    return () => clearTimeout(timer);
  }, [composing, locked, searchValue, filter?.search, onSearch]);

  useEffect(() => {
    setSearchValue(filter?.search || '');
  }, [filter?.journal, filter?.collection, filter?.search]);

  const handleFiles = async (files) => {
    for (const file of files) {
      const toastId = toast.loading(t('import.loading', { name: file.name }));
      try {
        const result = await api.uploadPdf(file);
        onImported(result, toastId);
      } catch (error) {
        toast.error(t('import.failed', { message: error.message }), { id: toastId });
      }
    }
  };

  const onFileInputChange = async (event) => {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    event.target.value = '';
    await handleFiles(files);
  };

  const batchParseAll = useCallback(async () => {
    if (!canEdit) {
      toast.error(t('common:connectWhitelistFirst'));
      return;
    }
    if (!total || batchParsing) return;
    setBatchParsing(true);
    const toastId = toast.loading(t('table.collecting'));
    try {
      const keys = await api.listItemKeys(filter);
      if (!keys.length) {
        throw new Error(t('table.nothingToParse'));
      }
      toast.loading(t('table.queuing', { count: keys.length }), { id: toastId });
      const response = await api.parseFulltextBatch(keys);
      const summary = response.summary || {};
      const parts = [];
      if (summary.queued) parts.push(t('table.queued', { count: summary.queued }));
      if (summary.skippedDone) {
        parts.push(t('table.skippedDone', { count: summary.skippedDone }));
      }
      if (summary.skippedRunning) {
        parts.push(t('table.skippedRunning', { count: summary.skippedRunning }));
      }
      if (summary.noPdf) parts.push(t('table.noPdf', { count: summary.noPdf }));
      if (summary.notFound) parts.push(t('table.notFound', { count: summary.notFound }));
      const text = parts.length ? parts.join('，') : t('table.noOp');
      if (summary.queued > 0) {
        toast.success(t('table.batchSuccess', { summary: text }), { id: toastId });
      } else {
        toast.info(t('table.batchInfo', { summary: text }), { id: toastId });
      }
    } catch (error) {
      toast.error(t('table.batchFailed', { message: error.message }), { id: toastId });
      throw error;
    } finally {
      setBatchParsing(false);
    }
  }, [canEdit, total, batchParsing, filter, t]);

  return (
    <header className="library-header">
      <h1 className="sr-only">{title}</h1>
      <PageActions>
        <span className="library-count" aria-live="polite">
          {!loading && t('table.itemCount', { count: total.toLocaleString() })}
        </span>
        <div className="library-heading-actions" inert={locked}>
          {canUseTable ? (
            <GlassTabs
              value={viewMode}
              onValueChange={(value) => {
                if (value) onViewModeChange?.(value);
              }}
              options={[
                {
                  value: 'list',
                  'aria-label': t('view.list'),
                  icon: <ListIcon size={15} aria-hidden />,
                },
                {
                  value: 'table',
                  'aria-label': t('view.table'),
                  icon: <Table2 size={15} aria-hidden />,
                },
              ]}
              size="sm"
              aria-label={t('view.list')}
            />
          ) : null}
          {tools}
          <OptionsMenu
            className="library-options"
            label={t('common:moreActions')}
            icon={<Ellipsis />}
            items={[
              { label: t('common:refreshList'), icon: <RefreshCw />, onSelect: refreshItems },
              ...(canEdit
                ? [
                    {
                      label: t('nav.mineruLog'),
                      icon: <ListChecks />,
                      onSelect: () => setLogOpen(true),
                    },
                    {
                      label: t('table.batchParse'),
                      icon: <Sparkles />,
                      disabled: batchParsing || !total || loading,
                      onSelect: () => {
                        setSubmitted(false);
                        setConfirming(true);
                      },
                    },
                  ]
                : []),
            ]}
          />
          {canEdit && (
            <input
              ref={fileInput}
              type="file"
              accept="application/pdf"
              multiple
              hidden
              onChange={onFileInputChange}
            />
          )}
        </div>
      </PageActions>
      <div className="library-controls">
        <QueryField
          disabled={locked}
          placeholder={t('search.placeholder')}
          mobilePlaceholder={t('search.mobilePlaceholder')}
          aria-label={t('search.label')}
          value={searchValue}
          onValueChange={setSearchValue}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !composing && searchValue.trim()) {
              event.preventDefault();
              navigate(`/search?q=${encodeURIComponent(searchValue.trim())}`);
            }
          }}
          className="library-search"
        />
        <LibraryFilters
          filter={filter}
          onFilterChange={onFilterChange}
          locked={locked}
          journalsVersion={journalsVersion}
        />
      </div>
      <div className="active-filters">
        {['journal', 'collection', 'year', 'yearStatus', 'hasPdf', 'hasFullText']
          .filter((field) => filter[field])
          .map((field) => (
            <Action
              key={field}
              size="sm"
              disabled={locked}
              title={t('common:clear') + ' · ' + filter[field]}
              onClick={() => onFilterChange({ [field]: null })}
            >
              <span className="truncate">
                {['hasPdf', 'hasFullText', 'yearStatus'].includes(field)
                  ? t(`resources.${field}.${filter[field]}`)
                  : field === 'year'
                    ? t('yearChip', { year: filter.year })
                    : field === 'collection'
                      ? t('workbench.collections') + ' · ' + filter.collection
                      : displayJournalName(filter.journal, t)}
              </span>
              <X />
            </Action>
          ))}
      </div>
      {canEdit && (
        <GlassDialog
          alert
          open={confirming}
          onOpenChange={(next) => {
            if (!batchParsing) setConfirming(next);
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
                      setConfirming(false);
                    } catch {}
                  }}
                >
                  {t('common:confirm')}
                </GlassDialogClose>
              )}
            </GlassDialogFooter>
          </GlassDialogContent>
        </GlassDialog>
      )}
      {canEdit ? (
        <MineruTaskLog open={logOpen} onOpenChange={setLogOpen} onSelectItem={onSelectItem} />
      ) : null}
    </header>
  );
});
