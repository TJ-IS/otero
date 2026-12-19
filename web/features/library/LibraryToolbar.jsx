import {
  GlassPopover,
  GlassPopoverTrigger,
  GlassPopoverContent,
  GlassPopoverTitle,
} from '@/components/liquid-glass/glass-popover';
import { PageActions } from '@/components/page-actions';
import { Action, GlassInput, QueryField } from '@/components/glass/actions';
import { Progress } from '@/components/glass/data';
import { lazy, memo, Suspense, useEffect, useRef, useState } from 'react';
import { useNavigate } from '@/lib/router';
import { useTranslation } from 'react-i18next';
import { RefreshCw, X, List as ListIcon, Table2, ListFilter } from 'lucide-react';
import { api } from '@/api/client';
import { UNFILED, filterTitle } from '@/lib/items';
import { useAuth } from '@/contexts/AuthContext';
import { useAsync } from '@/hooks/useAsync';

const loadSelect = () => import('@/components/liquid-glass/glass-select');
const GlassSelect = lazy(loadSelect);
const GlassTabs = lazy(() => import('@/components/liquid-glass/glass-tabs'));

function displayJournalName(name, t) {
  return name === UNFILED ? t('unfiled', { ns: 'common' }) : name;
}

const JournalPicker = memo(function JournalPicker({ filter, onFilterChange, version }) {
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

function LibraryFilters({ filter, onFilterChange, journalsVersion }) {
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
        className="filter-trigger"
        onPointerEnter={loadSelect}
        onFocus={loadSelect}
        aria-label={t('common:filters')}
        title={t('common:filters')}
      >
        <ListFilter size={18} />
      </GlassPopoverTrigger>
      <GlassPopoverContent className="library-filters" over="edge" align="end" sideOffset={8}>
        <GlassPopoverTitle>{t('common:filters')}</GlassPopoverTitle>
        <Suspense fallback={<Progress variant="message" />}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (valid) apply({ journal, year: year ? Number(year) : null, ...resources });
            }}
          >
            <div className="form-field">
              <span>{t('table.journal')}</span>
              <JournalPicker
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
                      ...choices.map((value) => ({
                        value,
                        label: t(`resources.${field}.${value}`),
                      })),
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
              <Action primary size="sm" type="submit" disabled={!valid}>
                {t('common:apply')}
              </Action>
            </div>
          </form>
        </Suspense>
      </GlassPopoverContent>
    </GlassPopover>
  );
}

export const LibraryToolbar = memo(function LibraryToolbar({
  filter,
  refreshItems,
  onSearch,
  onFilterChange,
  journalsVersion,
  total,
  loading,
  viewMode,
  onViewModeChange,
  canUseTable,
}) {
  const { t } = useTranslation(['library', 'common']);
  const [searchValue, setSearchValue] = useState(filter?.search || '');
  const [composing, setComposing] = useState(false);
  const pendingSearches = useRef(new Set());
  const filterContext = useRef({
    journal: filter?.journal,
    collection: filter?.collection,
  });
  const navigate = useNavigate();
  const title = filterTitle(filter, undefined, t);

  useEffect(() => {
    if (composing || searchValue === (filter?.search || '')) return;
    const timer = setTimeout(() => {
      pendingSearches.current.add(searchValue);
      onSearch(searchValue);
    }, 300);
    return () => clearTimeout(timer);
  }, [composing, searchValue, filter?.search, onSearch]);

  useEffect(() => {
    const previous = filterContext.current;
    const contextChanged =
      previous.journal !== filter?.journal || previous.collection !== filter?.collection;
    filterContext.current = {
      journal: filter?.journal,
      collection: filter?.collection,
    };
    const nextSearch = filter?.search || '';
    if (!contextChanged && pendingSearches.current.has(nextSearch)) {
      pendingSearches.current.delete(nextSearch);
      return;
    }
    pendingSearches.current.clear();
    setSearchValue(nextSearch);
  }, [filter?.collection, filter?.journal, filter?.search]);

  return (
    <header className="library-header">
      <h1 className="sr-only">{title}</h1>
      <PageActions>
        <span className="library-count" aria-live="polite">
          {!loading && t('table.itemCount', { count: total.toLocaleString() })}
        </span>
        <div className="library-heading-actions">
          {canUseTable ? (
            <Suspense fallback={null}>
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
            </Suspense>
          ) : null}
          <Action
            compact
            title={t('common:refreshList')}
            aria-label={t('common:refreshList')}
            onClick={refreshItems}
            disabled={loading}
          >
            <RefreshCw size={16} />
          </Action>
        </div>
      </PageActions>
      <div className="library-controls">
        <QueryField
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
    </header>
  );
});
