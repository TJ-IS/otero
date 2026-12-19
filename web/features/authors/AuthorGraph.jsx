import { overlayGlass } from '@/components/glass/materials';
import { InlineAction } from '@/components/glass/toolbar';
import { Status, Progress, EmptyState, ErrorState, Notice } from '@/components/glass/data';
import { Action, GlassInput, PanelDialog, QueryField } from '@/components/glass/actions';
import { GlassCard } from '@/components/liquid-glass/glass-card';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { RangeSlider } from '@/components/liquid-glass/controls/RangeSlider';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from '@/lib/router';
import { useTranslation } from 'react-i18next';
import { Network, BarChart3, SlidersHorizontal, X } from 'lucide-react';
import { useStats } from '@/features/dashboard/stats';
import { AnalysisHeader } from '@/features/dashboard/workspace';
import { api } from '@/api/client';
import { useScope } from '@/components/scope-provider';
import { AuthorGraphCanvas } from '@/features/authors/AuthorGraphCanvas';

const DEFAULT_FILTERS = {
  minPapers: 10,
  minCollaborations: 1,
  journal: '',
  yearFrom: '',
  yearTo: '',
};

const SIZE_METRIC_IDS = ['paperCount', 'degree', 'weightedDegree', 'betweenness'];

function useDebouncedValue(value, delay) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timeout = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timeout);
  }, [delay, value]);
  return debounced;
}

function parseYear(value) {
  if (value === '') return null;
  if (!/^\d{4}$/.test(String(value))) return undefined;
  const year = Number(value);
  return year >= 1500 && year <= 2099 ? year : undefined;
}

function graphFilters(params, journals) {
  const journal = params.get('journal');
  return {
    minPapers: Math.min(
      20,
      Math.max(1, parseInt(params.get('minPapers'), 10) || DEFAULT_FILTERS.minPapers),
    ),
    minCollaborations: Math.min(
      5,
      Math.max(
        1,
        parseInt(params.get('minCollaborations'), 10) || DEFAULT_FILTERS.minCollaborations,
      ),
    ),
    journal: journals.some((entry) => entry.name === journal) ? journal : '',
    yearFrom: params.get('yearFrom') || '',
    yearTo: params.get('yearTo') || '',
  };
}

function CompactField({ label, children, className = '' }) {
  return (
    <div className={`graph-field ${className}`}>
      <span className="graph-field-label">{label}</span>
      {children}
    </div>
  );
}

function GraphFilters({ children }) {
  const [open, setOpen] = useState(false);
  const { t } = useTranslation(['dashboard', 'common']);
  return (
    <>
      <Action
        compact
        title={t('authors.filters')}
        onClick={() => setOpen(true)}
        aria-label={t('authors.filters')}
      >
        <SlidersHorizontal size={17} />
      </Action>
      <GlassDialog open={open} onOpenChange={setOpen}>
        <PanelDialog className="graph-options">
          <header className="dialog-heading">
            <GlassDialogTitle>{t('authors.filters')}</GlassDialogTitle>
          </header>
          {children}
          <div className="dialog-footer">
            <GlassDialogClose variant="solid">{t('common:close')}</GlassDialogClose>
          </div>
        </PanelDialog>
      </GlassDialog>
    </>
  );
}

export function AuthorGraph() {
  const navigate = useNavigate();
  const { journals } = useScope();
  const { t, i18n } = useTranslation(['dashboard', 'common']);
  const [params] = useSearchParams();
  const [filters, setFilters] = useState(() => graphFilters(params, journals));
  const debouncedFilters = useDebouncedValue(filters, 280);
  const [sizeMetric, setSizeMetric] = useState(() =>
    SIZE_METRIC_IDS.includes(params.get('sizeMetric')) ? params.get('sizeMetric') : 'paperCount',
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const resultsId = useId();
  const [selectedId, setSelectedId] = useState(() => Number(params.get('node')) || null);
  const [focusToken, setFocusToken] = useState(0);

  const yearFrom = parseYear(debouncedFilters.yearFrom);
  const yearTo = parseYear(debouncedFilters.yearTo);
  const yearError =
    yearFrom === undefined || yearTo === undefined
      ? t('authors.yearInvalid')
      : yearFrom != null && yearTo != null && yearFrom > yearTo
        ? t('authors.yearOrder')
        : null;

  useEffect(() => {
    const url = new URL(window.location.href);
    for (const field of ['journal', 'yearFrom', 'yearTo']) {
      const value = filters[field];
      if (value && (field === 'journal' || parseYear(value))) url.searchParams.set(field, value);
      else url.searchParams.delete(field);
    }
    for (const field of ['minPapers', 'minCollaborations']) {
      if (filters[field] === DEFAULT_FILTERS[field]) url.searchParams.delete(field);
      else url.searchParams.set(field, filters[field]);
    }
    if (sizeMetric === 'paperCount') url.searchParams.delete('sizeMetric');
    else url.searchParams.set('sizeMetric', sizeMetric);
    if (selectedId) url.searchParams.set('node', selectedId);
    else url.searchParams.delete('node');
    if (url.href !== window.location.href)
      navigate(url.pathname + url.search + url.hash, { replace: true, scroll: false });
  }, [filters, sizeMetric, selectedId, navigate]);

  const path = yearError ? null : api.authorGraphPath({ ...debouncedFilters, yearFrom, yearTo });
  const stats = useStats(path);
  const { data: graph, loading, error } = stats;

  const nodes = useMemo(() => graph?.nodes || [], [graph]);
  const searchMatches = useMemo(() => {
    const normalized = searchQuery.trim().toLocaleLowerCase();
    if (!normalized) return [];
    return nodes.filter((node) => node.name.toLocaleLowerCase().includes(normalized)).slice(0, 7);
  }, [nodes, searchQuery]);
  const showResults = searchOpen && Boolean(searchQuery.trim());
  const activeOption =
    showResults && searchMatches[highlight] ? `${resultsId}-${highlight}` : undefined;

  useEffect(() => {
    if (activeOption) document.getElementById(activeOption)?.scrollIntoView({ block: 'nearest' });
  }, [activeOption]);

  const updateFilter = useCallback((key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
  }, []);

  const chooseAuthor = useCallback((id) => {
    setSelectedId(id);
    setSearchOpen(false);
    setFocusToken((token) => token + 1);
  }, []);

  function handleSearchKey(event) {
    if (event.key === 'Escape' && showResults) {
      event.preventDefault();
      setSearchOpen(false);
      return;
    }
    const count = searchMatches.length;
    if (!count) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setSearchOpen(true);
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      const current = activeOption ? highlight : direction > 0 ? -1 : 0;
      setHighlight((current + direction + count) % count);
    } else if (event.key === 'Enter' && showResults) {
      event.preventDefault();
      chooseAuthor((searchMatches[highlight] || searchMatches[0]).id);
    }
  }

  const openAuthor = useCallback(
    (id) => {
      navigate(`/authors/${id}${window.location.search}`);
    },
    [navigate],
  );

  const resetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS);
    setSizeMetric('paperCount');
    setSearchQuery('');
    setSelectedId(null);
  }, []);

  const meta = graph?.meta;
  const statsParams = new URLSearchParams(params);
  if (params.has('journal')) {
    statsParams.set('graphJournal', params.get('journal'));
    statsParams.delete('journal');
  }
  const applied = [
    ['journal', filters.journal],
    ['yearFrom', filters.yearFrom && `${t('authors.yearFrom')} ${filters.yearFrom}`],
    ['yearTo', filters.yearTo && `${t('authors.yearTo')} ${filters.yearTo}`],
    [
      'minPapers',
      filters.minPapers !== DEFAULT_FILTERS.minPapers &&
        t('authors.minPapers', { count: filters.minPapers }),
    ],
    [
      'minCollaborations',
      filters.minCollaborations !== DEFAULT_FILTERS.minCollaborations &&
        t('authors.minCollab', { count: filters.minCollaborations }),
    ],
    ['sizeMetric', sizeMetric !== 'paperCount' && t(`authors.sizeBy.${sizeMetric}`)],
  ].filter(([, label]) => label);

  useEffect(() => {
    if (graph && !nodes.length) setSelectedId(null);
  }, [graph, nodes.length]);

  return (
    <div className="page wide author-graph-page relative flex flex-col overflow-hidden">
      <AnalysisHeader title={t('nav.authors')} queries={yearError ? [] : [stats]}>
        <Action compact asChild title={t('authors.statsTitle')}>
          <Link to={`/dashboard/authors/stats?${statsParams}`} aria-label={t('authors.statsTitle')}>
            <BarChart3 />
          </Link>
        </Action>
      </AnalysisHeader>
      <header className="graph-header">
        <div className="toolbar">
          <div
            className="graph-search"
            onFocus={() => {
              setHighlight(-1);
              setSearchOpen(true);
            }}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setSearchOpen(false);
            }}
          >
            <QueryField
              type="search"
              role="combobox"
              aria-autocomplete="list"
              aria-controls={showResults ? resultsId : undefined}
              aria-expanded={showResults}
              aria-activedescendant={activeOption}
              value={searchQuery}
              onValueChange={(nextValue) => {
                setSearchQuery(nextValue);
                setHighlight(-1);
                setSearchOpen(true);
              }}
              onKeyDown={handleSearchKey}
              placeholder={t('authors.searchPlaceholder')}
              mobilePlaceholder={t('authors.searchMobile')}
              aria-label={t('authors.searchPlaceholder')}
            />
            {showResults ? (
              <GlassCard
                {...overlayGlass}
                id={resultsId}
                role="listbox"
                aria-label={t('authors.searchPlaceholder')}
                className="graph-results"
              >
                {searchMatches.length ? (
                  searchMatches.map((node, index) => (
                    <InlineAction
                      key={node.id}
                      id={`${resultsId}-${index}`}
                      role="option"
                      tabIndex={-1}
                      aria-selected={index === highlight}
                      onMouseDown={(event) => event.preventDefault()}
                      className="graph-result"
                      onClick={() => chooseAuthor(node.id)}
                    >
                      <span className="min-w-0 truncate">{node.name}</span>
                      <span className="graph-result-meta">
                        {t('authors.nPapersShort', { count: node.paperCount })}
                      </span>
                    </InlineAction>
                  ))
                ) : (
                  <p className="muted p-3" role="option" aria-selected="false" aria-disabled="true">
                    {t('authors.noMatchScholars')}
                  </p>
                )}
              </GlassCard>
            ) : null}
          </div>

          {meta ? (
            <div className="graph-counts">
              <Status variant="secondary" className="font-normal tabular-nums">
                {t('authors.nScholars', { count: meta.nodeCount })}
              </Status>
              <Status variant="secondary" className="font-normal tabular-nums">
                {t('authors.nEdges', { count: meta.edgeCount })}
              </Status>
              {meta.communityCount != null && (
                <Status variant="secondary" className="font-normal tabular-nums">
                  {t('authors.nCommunities', { count: meta.communityCount })}
                </Status>
              )}
            </div>
          ) : null}
        </div>
        <GraphFilters>
          <div className="graph-filters">
            <CompactField label={t('authors.journal')} className="w-64">
              <GlassSelect
                className="picker"
                label={t('authors.allBasketJournals')}
                options={[
                  { value: 'all', label: t('authors.allBasketJournals') },
                  ...journals.map(({ name: journal }) => ({ value: journal, label: journal })),
                ]}
                value={filters.journal || 'all'}
                onValueChange={(value) => updateFilter('journal', value === 'all' ? '' : value)}
              />
            </CompactField>

            <CompactField label={t('authors.yearFrom')} className="w-24">
              <GlassInput
                clearable={false}
                type="number"
                aria-label={t('authors.yearFrom')}
                min="1500"
                max="2099"
                inputMode="numeric"
                value={filters.yearFrom}
                onValueChange={(nextValue) => updateFilter('yearFrom', nextValue)}
                size="lg"
                className="tabular-nums"
                placeholder={t('authors.unlimited')}
              />
            </CompactField>
            <CompactField label={t('authors.yearTo')} className="w-24">
              <GlassInput
                clearable={false}
                type="number"
                aria-label={t('authors.yearTo')}
                min="1500"
                max="2099"
                inputMode="numeric"
                value={filters.yearTo}
                onValueChange={(nextValue) => updateFilter('yearTo', nextValue)}
                size="lg"
                className="tabular-nums"
                placeholder={t('authors.unlimited')}
              />
            </CompactField>

            <CompactField
              label={t('authors.minPapers', { count: filters.minPapers })}
              className="w-36"
            >
              <RangeSlider
                min={1}
                max={20}
                step={1}
                label={t('authors.minPapersAria')}
                showValue={false}
                startIcon="none"
                endIcon="none"
                value={filters.minPapers}
                onChange={(value) => updateFilter('minPapers', value)}
              />
            </CompactField>

            <CompactField
              label={t('authors.minCollab', { count: filters.minCollaborations })}
              className="w-36"
            >
              <RangeSlider
                min={1}
                max={5}
                step={1}
                label={t('authors.minCollabAria')}
                showValue={false}
                startIcon="none"
                endIcon="none"
                value={filters.minCollaborations}
                onChange={(value) => updateFilter('minCollaborations', value)}
              />
            </CompactField>

            <CompactField label={t('authors.nodeSize')} className="w-36">
              <GlassSelect
                className="picker"
                label={t('authors.sizeBy.' + sizeMetric)}
                options={SIZE_METRIC_IDS.map((metric) => ({
                  value: metric,
                  label: t('authors.sizeBy.' + metric),
                }))}
                value={sizeMetric}
                onValueChange={setSizeMetric}
              />
            </CompactField>

            <Action onClick={resetFilters}>
              <SlidersHorizontal className="size-4" />
              {t('authors.resetFilters')}
            </Action>
          </div>
        </GraphFilters>
        <div className="active-filters graph-chips">
          {applied.map(([field, label]) => (
            <Action
              key={field}
              size="sm"
              title={`${t('common:clear')} · ${label}`}
              onClick={() =>
                field === 'sizeMetric'
                  ? setSizeMetric('paperCount')
                  : updateFilter(field, DEFAULT_FILTERS[field])
              }
            >
              <span className="truncate">{label}</span>
              <X size={14} />
            </Action>
          ))}
        </div>
      </header>

      {yearError ? (
        <Notice tone="error" className="mx-1 mt-1">
          {yearError}
        </Notice>
      ) : null}

      {meta?.truncated ? (
        <Notice tone="warning" className="mx-1 mt-1">
          {t('authors.truncatedNote', {
            eligible: meta.eligibleNodeCount.toLocaleString(i18n.language),
            shown: meta.nodeCount.toLocaleString(i18n.language),
          })}
        </Notice>
      ) : null}

      {loading && <Progress label={t(graph ? 'authors.updating' : 'authors.computing')} />}

      {!graph && !loading && error ? (
        <ErrorState
          className="flex-1"
          message={t('authors.loadFailed')}
          description={error.message}
          onRetry={stats.refresh}
        />
      ) : null}

      {graph && nodes.length === 0 ? (
        <EmptyState
          className="flex-1"
          icon={Network}
          title={t('authors.emptyNetwork')}
          description={t('authors.emptyHint')}
          action={
            <Action size="sm" onClick={resetFilters}>
              {t('authors.resetFilters')}
            </Action>
          }
        />
      ) : null}

      {graph && nodes.length > 0 ? (
        <AuthorGraphCanvas
          nodes={nodes}
          edges={graph.edges || []}
          communities={graph.communities || []}
          meta={meta}
          sizeMetric={sizeMetric}
          searchQuery={searchQuery}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onOpenAuthor={openAuthor}
          focusToken={focusToken}
        />
      ) : null}
    </div>
  );
}
