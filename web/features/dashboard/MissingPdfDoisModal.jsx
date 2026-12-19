import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight, Copy, Download, RefreshCw } from 'lucide-react';
import { api } from '@/api/client';
import { useAsync } from '@/hooks/useAsync';
import { copyText } from '@/lib/clipboard';
import { Action, PanelDialog, QueryField } from '@/components/glass/actions';
import { EmptyState, ErrorState, Progress } from '@/components/glass/data';
import { InlineAction, PageButtons } from '@/components/glass/toolbar';
import {
  GlassDialog,
  GlassDialogDescription,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { toast } from '@/components/liquid-glass/glass-toast';

const pageSize = 100;

function doiText(rows) {
  return rows.map(({ doi }) => doi).join('\n');
}

function downloadDois(journal, year, rows) {
  const file = new Blob([doiText(rows), '\n'], { type: 'text/plain;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  const name = journal.replace(/[\\/:*?"<>|]/g, '-');
  link.download = [name, year === '0' ? 'undated' : year, 'missing-pdf-dois.txt']
    .filter(Boolean)
    .join('-');
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function MissingPdfDoisModal({ journal, onClose, onRefresh }) {
  const { t, i18n } = useTranslation(['dashboard', 'common']);
  const [query, setQuery] = useState('');
  const [year, setYear] = useState('');
  const [page, setPage] = useState(1);
  const { data, loading, error, refresh } = useAsync(
    (signal) => api.getJournalMissingPdfDois({ journal, signal }),
    [journal],
  );
  const needle = query.trim().toLowerCase();
  const matches = useMemo(() => {
    const rows = [];
    for (const group of data?.years || []) {
      if (year && String(group.year) !== year) continue;
      for (const doi of group.dois) {
        if (!needle || doi.toLowerCase().includes(needle)) rows.push({ doi, year: group.year });
      }
    }
    return rows;
  }, [data, needle, year]);
  const total = matches.length;
  const totalPages = Math.ceil(total / pageSize);
  const start = (page - 1) * pageSize;
  const visible = matches.slice(start, start + pageSize);
  // Keep a completed year selected after refresh so a batch stays scoped to that year.
  const years = new Set(data?.years.map((group) => String(group.year)));
  if (year) years.add(year);
  const yearOptions = [
    { value: '', label: t('timeline.all') },
    ...Array.from(years, (value) => ({
      value,
      label: value === '0' ? t('missingPdf.unknownYear') : value,
    })),
  ];

  function reload() {
    setPage(1);
    refresh();
    onRefresh();
  }

  async function copy(rows) {
    try {
      await copyText(doiText(rows));
      toast.success(
        rows.length === 1
          ? t('missingDois.copiedOne')
          : t('missingDois.copiedCount', { count: rows.length.toLocaleString(i18n.language) }),
      );
    } catch {
      toast.error(t('common:copyFailed'));
    }
  }

  return (
    <GlassDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <PanelDialog className="missing-pdf-dialog max-w-2xl">
        <header className="dialog-heading">
          <div className="flex items-center gap-3">
            <GlassDialogTitle>{t('missingPdf.title')}</GlassDialogTitle>
            <Action
              compact
              icon={<RefreshCw />}
              title={t('common:refreshList')}
              onClick={reload}
              disabled={loading}
            />
          </div>
          <GlassDialogDescription>
            {journal}
            {!loading && !error && t('missingPdf.total', { count: total })}
          </GlassDialogDescription>
        </header>
        <div className="toolbar doi-filter">
          <QueryField
            type="search"
            value={query}
            placeholder={t('missingDois.filterPlaceholder')}
            aria-label={t('missingDois.filterPlaceholder')}
            onValueChange={(value) => {
              setQuery(value);
              setPage(1);
            }}
          />
          <GlassSelect
            className="picker"
            label={t('timeline.colYear')}
            options={yearOptions}
            value={year}
            onValueChange={(value) => {
              setYear(value || '');
              setPage(1);
            }}
          />
          <Action icon={<Copy />} onClick={() => copy(matches)} disabled={loading || !total}>
            {needle || year ? t('missingDois.copyFiltered') : t('missingDois.copyAll')}
          </Action>
          <Action
            icon={<Download />}
            disabled={loading || !total}
            onClick={() => downloadDois(journal, year, matches)}
          >
            {t('missingPdf.export')}
          </Action>
        </div>
        {loading ? (
          <Progress variant="message" className="h-72" label={t('loading')} />
        ) : error ? (
          <ErrorState className="h-72" message={t('missingDois.loadFailed')} onRetry={refresh} />
        ) : !total ? (
          <EmptyState
            className="h-72"
            title={t(needle || year ? 'missingDois.noMatch' : 'missingPdf.empty')}
          />
        ) : (
          <ul className="missing-pdf-list" key={`${year}:${needle}:${page}`}>
            {visible.map((row) => (
              <li key={row.doi}>
                <span className="muted tabular-nums">{row.year || '—'}</span>
                <a
                  href={`https://doi.org/${row.doi.split('/').map(encodeURIComponent).join('/')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span className="font-mono">{row.doi}</span>
                  <ArrowUpRight size={14} aria-hidden />
                </a>
                <InlineAction
                  title={t('missingDois.clickCopy')}
                  aria-label={t('missingPdf.copy', { doi: row.doi })}
                  onClick={() => copy([row])}
                >
                  <Copy size={15} aria-hidden />
                </InlineAction>
              </li>
            ))}
          </ul>
        )}
        {!loading && totalPages > 1 && (
          <footer className="panel-footer">
            <span className="muted tabular-nums">
              {page} / {totalPages}
            </span>
            <InlineAction className="inline-link" onClick={() => copy(visible)}>
              {t('missingPdf.copyPage')}
            </InlineAction>
            <PageButtons
              label={t('missingPdf.title')}
              page={page}
              totalPages={totalPages}
              onChange={setPage}
            />
          </footer>
        )}
      </PanelDialog>
    </GlassDialog>
  );
}
