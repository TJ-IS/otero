import { overlayGlass } from '@/components/glass/materials';
import { InlineAction } from '@/components/glass/toolbar';
import { DataPanel, Status, Progress, EmptyState, ErrorState } from '@/components/glass/data';
import { Action, GlassInput } from '@/components/glass/actions';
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
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Loader2, RefreshCw, Search, PanelRightOpen } from 'lucide-react';
import { ArticleInspector } from '@/components/ArticleInspector';
import { ItemDetail } from '@/components/ItemDetail';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/api/client';
import { Timestamp } from './RecordFields';
import { PageHeader } from '@/components/PageHeader';

function ItemKeyButton({ itemKey, onSelect }) {
  const { t } = useTranslation('admin');
  return (
    <InlineAction
      onClick={() => onSelect(itemKey)}
      className="inline-link font-mono text-[11.5px] hover:underline"
      title={t('duplicates.openItem')}
    >
      {itemKey} <PanelRightOpen className="size-3" />
    </InlineAction>
  );
}

function DuplicateGroup({ label, count, keys, dates, titles, onSelectItem }) {
  const { t } = useTranslation('admin');
  return (
    <DataPanel className="duplicate-group">
      <div className="group-content">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="min-w-0 font-semibold">{label}</span>
          <Status variant="secondary" className="shrink-0">
            {t('duplicates.copies', { count })}
          </Status>
        </div>
        <ul className="space-y-1">
          {keys?.map((key, i) => (
            <li key={key}>
              {titles?.[i] && <span>{titles[i]}</span>}
              <ItemKeyButton itemKey={key} onSelect={onSelectItem} />
              {dates?.[i] && <Timestamp value={dates[i]} />}
            </li>
          ))}
        </ul>
      </div>
    </DataPanel>
  );
}

function AllDuplicates({ onSelectItem, version }) {
  const { t } = useTranslation('admin');
  const { data, error, loading, refresh } = useAsync(
    (signal) => api.getAdminDuplicates({ signal }),
    [version],
  );

  if (loading && !data) {
    return <Progress label={t('duplicates.scanning')} />;
  }

  if (error) {
    return <ErrorState message={error.message} onRetry={refresh} />;
  }

  const { duplicateDois = [], duplicateTitles = [], summary } = data || {};

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div className="flex flex-wrap gap-2">
          <Status variant="secondary">
            {t('duplicates.doiGroups', { count: summary?.totalDoiDuplicates ?? 0 })}
          </Status>
          <Status variant="secondary">
            {t('duplicates.titleGroups', { count: summary?.totalTitleDuplicates ?? 0 })}
          </Status>
          <Status variant="secondary">
            {t('duplicates.affected', { count: summary?.affectedItems ?? 0 })}
          </Status>
        </div>
        <Action size="sm" onClick={refresh} disabled={loading}>
          <RefreshCw className={`mr-1.5 size-3.5 ${loading ? 'animate-spin' : ''}`} />{' '}
          {t('duplicates.rescan')}
        </Action>
      </div>

      {duplicateDois.length === 0 && duplicateTitles.length === 0 && (
        <EmptyState title={t('duplicates.noneFound')} />
      )}

      {duplicateDois.length > 0 && (
        <section className="page-section">
          <h3 className="section-heading">
            <Copy className="size-4" /> {t('duplicates.doiExact')}
          </h3>
          <div className="grid gap-3 md:grid-cols-2">
            {duplicateDois.map((d) => (
              <DuplicateGroup
                key={d.doi}
                label={d.doi}
                count={d.count}
                keys={d.item_keys}
                dates={d.dates_added}
                titles={d.titles}
                onSelectItem={onSelectItem}
              />
            ))}
          </div>
        </section>
      )}

      {duplicateTitles.length > 0 && (
        <section className="page-section">
          <h3 className="section-heading">
            <Copy className="size-4" /> {t('duplicates.titleDup')}
          </h3>
          <div className="grid gap-3 md:grid-cols-2">
            {duplicateTitles.map((d, i) => (
              <DuplicateGroup
                key={i}
                label={d.original_titles?.[0] || d.normalized_title}
                count={d.count}
                keys={d.item_keys}
                titles={d.original_titles}
                onSelectItem={onSelectItem}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function DuplicateSearch({ onSelectItem }) {
  const { t } = useTranslation('admin');
  const [form, setForm] = useState({ doi: '', title: '', author: '' });
  const [query, setQuery] = useState(null);
  const {
    data: result,
    loading,
    error,
    refresh,
  } = useAsync((signal) => api.checkAdminDuplicates({ ...query, signal }), [query], {
    enabled: Boolean(query),
  });
  const valid = Object.values(form).some((value) => value.trim());
  function onSearch(event) {
    event.preventDefault();
    if (!valid) return;
    setQuery(
      Object.fromEntries(Object.entries(form).map(([field, value]) => [field, value.trim()])),
    );
  }

  return (
    <div className="space-y-4">
      <DataPanel>
        <header className="group-heading">
          <h2 className="group-title">{t('duplicates.precheckTitle')}</h2>
          <div className="group-summary">{t('duplicates.precheckDesc')}</div>
        </header>
        <div className="group-content">
          <form onSubmit={onSearch} className="grid gap-3 sm:grid-cols-3">
            <GlassInput
              clearable={false}
              placeholder="DOI"
              aria-label="DOI"
              value={form.doi}
              onValueChange={(nextValue) => setForm({ ...form, doi: nextValue })}
            />
            <GlassInput
              clearable={false}
              placeholder={t('duplicates.phTitle')}
              aria-label={t('duplicates.phTitle')}
              value={form.title}
              onValueChange={(nextValue) => setForm({ ...form, title: nextValue })}
            />
            <GlassInput
              clearable={false}
              placeholder={t('duplicates.phAuthor')}
              aria-label={t('duplicates.phAuthor')}
              value={form.author}
              onValueChange={(nextValue) => setForm({ ...form, author: nextValue })}
            />
            <div className="sm:col-span-3">
              <Action type="submit" size="sm" disabled={loading || !valid}>
                {loading ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                ) : (
                  <Search className="mr-1.5 size-3.5" />
                )}
                {t('duplicates.query')}
              </Action>
            </div>
          </form>
        </div>
      </DataPanel>

      {error && <ErrorState className="py-8" message={error.message} onRetry={refresh} />}

      {result && !error && !loading && <SearchResult result={result} onSelectItem={onSelectItem} />}
    </div>
  );
}

function SearchResult({ result, onSelectItem }) {
  const { t } = useTranslation('admin');
  const doiHits = result.byDoi || [];
  const titleExact = result.byTitle?.exact || [];
  const titleFuzzy = result.byTitle?.fuzzy || [];
  const authorHits = result.byAuthor || [];
  const nothing = !doiHits.length && !titleExact.length && !titleFuzzy.length && !authorHits.length;

  if (nothing) {
    return (
      <DataPanel>
        <div className="group-content">
          <EmptyState className="py-8" title={t('duplicates.safe')} />
        </div>
      </DataPanel>
    );
  }

  return (
    <div className="space-y-3">
      {doiHits.length > 0 && (
        <ResultBlock
          title={t('duplicates.doiHit')}
          tone="destructive"
          rows={doiHits.map((r) => ({ key: r.key, extra: r.doi }))}
          onSelectItem={onSelectItem}
        />
      )}
      {titleExact.length > 0 && (
        <ResultBlock
          title={t('duplicates.titleExact')}
          tone="destructive"
          rows={titleExact.map((r) => ({ key: r.key, extra: r.title }))}
          onSelectItem={onSelectItem}
        />
      )}
      {titleFuzzy.length > 0 && (
        <ResultBlock
          title={t('duplicates.titleSimilar')}
          tone="warning"
          rows={titleFuzzy.map((r) => ({
            key: r.key,
            extra: `${r.title} (${Math.round(r.similarity_score * 100)}%)`,
          }))}
          onSelectItem={onSelectItem}
        />
      )}
      {authorHits.length > 0 && (
        <ResultBlock
          title={t('duplicates.authorMatch')}
          tone="secondary"
          rows={authorHits.map((r) => ({
            key: r.key,
            extra: `${r.firstName || ''} ${r.lastName || ''}`.trim(),
          }))}
          onSelectItem={onSelectItem}
        />
      )}
    </div>
  );
}

function ResultBlock({ title, tone, rows, onSelectItem }) {
  const badgeVariant = tone === 'warning' ? 'warning' : tone;
  return (
    <DataPanel>
      <header className="group-heading">
        <h2 className="group-title flex items-center gap-2">
          <Status variant={badgeVariant}>{rows.length}</Status> {title}
        </h2>
      </header>
      <div className="group-content">
        <ul className="divide-y">
          {rows.map((r, i) => (
            <li
              key={`${r.key}-${i}`}
              className="flex items-center justify-between gap-2 py-1.5 text-sm"
            >
              <ItemKeyButton itemKey={r.key} onSelect={onSelectItem} />
              <span className="muted min-w-0 truncate text-[11px]">{r.extra}</span>
            </li>
          ))}
        </ul>
      </div>
    </DataPanel>
  );
}

export function DuplicatesPanel() {
  const { t } = useTranslation(['admin', 'common']);
  const [selectedKey, setSelectedKey] = useState(null);
  const [detailDirty, setDetailDirty] = useState(false);
  const [pendingKey, setPendingKey] = useState(null);
  const [section, setSection] = useState('all');
  const [duplicatesVersion, setDuplicatesVersion] = useState(0);

  const selectItem = useCallback(
    (key) => {
      if (key === selectedKey) return;
      if (detailDirty) {
        setPendingKey(key);
        return;
      }
      setSelectedKey(key);
    },
    [detailDirty, selectedKey],
  );

  const closeDetail = useCallback(() => {
    if (detailDirty) {
      toast.info(t('common:unsavedChangesToast'), { description: t('common:unsavedCloseDesc') });
      return;
    }
    setSelectedKey(null);
  }, [detailDirty, t]);

  const confirmSwitch = useCallback(() => {
    setDetailDirty(false);
    setSelectedKey(pendingKey);
    setPendingKey(null);
  }, [pendingKey]);

  const handleDeleted = useCallback(() => {
    setSelectedKey(null);
    setDetailDirty(false);
    setDuplicatesVersion((version) => version + 1);
    toast.success(t('duplicates.itemDeleted'));
  }, [t]);

  const handleChanged = useCallback(() => {
    setDuplicatesVersion((version) => version + 1);
  }, []);

  return (
    <div className="relative h-full min-h-0 overflow-hidden">
      <div className="h-full overflow-auto">
        <div className="page page-stack">
          <PageHeader eyebrow={t('common:nav.admin')} title={t('duplicates.title')} />
          <div className="switcher section">
            <div className="segments">
              <GlassTabs
                aria-label={t('duplicates.title')}
                value={section}
                onValueChange={setSection}
                options={[
                  { value: 'all', label: t('duplicates.tabAll') },
                  { value: 'search', label: t('duplicates.tabSearch') },
                ]}
              />
            </div>
            {section === 'all' && (
              <section className="mt-4">
                <AllDuplicates onSelectItem={selectItem} version={duplicatesVersion} />
              </section>
            )}
            {section === 'search' && (
              <section className="mt-4">
                <DuplicateSearch key={duplicatesVersion} onSelectItem={selectItem} />
              </section>
            )}
          </div>
        </div>
      </div>

      <ArticleInspector open={!!selectedKey} onClose={closeDetail}>
        {selectedKey ? (
          <ItemDetail
            scope="all"
            key={selectedKey}
            itemKey={selectedKey}
            onDeleted={handleDeleted}
            onChanged={handleChanged}
            onDirtyChange={setDetailDirty}
          />
        ) : null}
      </ArticleInspector>

      <GlassDialog
        alert
        open={!!pendingKey}
        onOpenChange={(open) => {
          if (!open) setPendingKey(null);
        }}
      >
        <GlassDialogContent {...overlayGlass}>
          <header>
            <GlassDialogTitle>{t('common:unsavedSwitchTitle')}</GlassDialogTitle>
            <GlassDialogDescription>{t('common:unsavedSwitchDesc')}</GlassDialogDescription>
          </header>
          <GlassDialogFooter>
            <GlassDialogClose>{t('common:continueEditing')}</GlassDialogClose>
            <GlassDialogClose variant="destructive" onClick={confirmSwitch}>
              {t('common:discardAndSwitch')}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  );
}
