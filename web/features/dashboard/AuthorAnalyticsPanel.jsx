import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, X } from 'lucide-react';
import { Link } from '@/lib/router';
import { useScope } from '@/components/scope-provider';
import { CoverageBar, EmptyState } from '@/components/glass/data';
import { Action, QueryField } from '@/components/glass/actions';
import { GlassTabs } from '@/components/liquid-glass/glass-tabs';
import {
  AnalysisBrowser,
  AnalysisList,
  AnalysisRow,
  percent,
  useAnalysisParams,
  useValidSelection,
} from './workspace';

function AuthorDistribution({ title, rows, highlight }) {
  const { t, i18n } = useTranslation('dashboard');
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  return (
    <section className="analysis-section">
      <h3>{title}</h3>
      {total ? (
        <dl className="author-distribution">
          {rows.map((row) => (
            <div
              key={row.label}
              data-selected={(row.id === highlight && highlight != null) || undefined}
            >
              <dt>{row.label}</dt>
              <dd>
                <CoverageBar value={(100 * row.count) / total} />
                <strong>{row.count.toLocaleString(i18n.language)}</strong>
                <span>{percent(row.count, total, i18n.language)}</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <EmptyState title={t('noData')} />
      )}
    </section>
  );
}

function inBucket(id, count) {
  if (count == null) return false;
  const [min, max] = id.replace('+', '').split('-').map(Number);
  return count >= min && (id.endsWith('+') || count <= (max ?? min));
}

export function AuthorAnalyticsPanel({ data }) {
  const { t, i18n } = useTranslation(['dashboard', 'common']);
  const { journals } = useScope();
  const [params, select] = useAnalysisParams();
  const [query, setQuery] = useState('');
  const core = params.get('view') === 'core';
  const groups = core ? data.journalCores || [] : [{ journal: null, authors: data.topAuthors }];
  const group = groups.find((entry) => entry.journal === params.get('journal'));
  const selected = group?.authors.find((author) => String(author.id) === params.get('author'));
  const globalAuthor = selected && data.topAuthors.find((author) => author.id === selected.id);
  const coreRanks = selected
    ? (data.journalCores || []).flatMap((row) => {
        const rank = row.authors.findIndex((a) => a.id === selected.id);
        return rank < 0 || row.journal === group.journal
          ? []
          : [{ journal: row.journal, rank: rank + 1, count: row.authors[rank].paperCount }];
      })
    : [];
  const bucket = data.papersPerAuthor.find((row) => inBucket(row.id, globalAuthor?.paperCount));
  useValidSelection({
    view: core ? 'core' : null,
    author: selected?.id,
    journal: selected ? group.journal : null,
  });
  const abbreviations = new Map(journals.map((row) => [row.name, row.abbr]));
  const needle = query.trim().toLowerCase();
  const name = (author) => author.name || t('authors.unnamed');
  const format = (value) => value.toLocaleString(i18n.language);
  const ranked = groups
    .map(({ journal, authors }) => ({
      journal,
      authors: authors
        .map((author, index) => ({ ...author, rank: index + 1 }))
        .filter((author) =>
          `${name(author)} ${journal || ''} ${abbreviations.get(journal) || ''}`
            .toLowerCase()
            .includes(needle),
        ),
    }))
    .filter((entry) => entry.authors.length);
  function localize(rows, kind) {
    return rows.map((row) => ({
      ...row,
      label: t(`buckets.${kind}.${row.id}`, { defaultValue: row.label }),
    }));
  }
  const roles = data.creatorTypes
    .map((row) => ({ ...row, label: t(`authors.role.${row.type}`, { defaultValue: row.type }) }))
    .sort((a, b) => b.count - a.count);
  return (
    <AnalysisBrowser
      label={t('authors.choose')}
      title={t('authors.statsTitle')}
      selection={`${group?.journal || ''}/${selected?.id || ''}`}
      renderList={(close) => (
        <AnalysisList
          controls={
            <>
              <QueryField
                type="search"
                placeholder={t('authors.searchRank')}
                aria-label={t('authors.searchRank')}
                value={query}
                onValueChange={setQuery}
              />
              <GlassTabs
                size="sm"
                aria-label={t('authors.statsTitle')}
                value={core ? 'core' : 'top'}
                options={[
                  { value: 'top', label: t('authors.ranking') },
                  { value: 'core', label: t('authors.byJournal') },
                ]}
                onValueChange={(view) => {
                  setQuery('');
                  select({ view: view === 'core' ? view : null, author: null, journal: null });
                }}
              />
            </>
          }
        >
          <p className="search-summary">
            {t(core ? 'authors.coreAuthorsDesc' : 'authors.topAuthors')}
          </p>
          {ranked.map(({ journal, authors }) => (
            <section key={journal || 'top'}>
              {journal && <h3 className="ranking-journal">{journal}</h3>}
              {authors.map((author) => (
                <AnalysisRow
                  key={author.id}
                  id={author.id}
                  selected={author.id === selected?.id && group?.journal === journal}
                  title={
                    <span className="author-row">
                      <span>{name(author)}</span>
                      <small>{t('authors.nPapersShort', { count: author.paperCount })}</small>
                    </span>
                  }
                  onSelect={() => {
                    select({ author: author.id, journal });
                    close();
                  }}
                >
                  <span className="rank-number">{author.rank}</span>
                </AnalysisRow>
              ))}
            </section>
          ))}
          {!ranked.length && <EmptyState title={t('noData')} />}
        </AnalysisList>
      )}
    >
      {selected && (
        <section className="author-selection" aria-live="polite">
          <header className="analysis-heading">
            <h2>{name(selected)}</h2>
            <Action
              compact
              title={t('common:close')}
              onClick={() => select({ author: null, journal: null })}
            >
              <X />
            </Action>
          </header>
          <div className="analysis-line">
            <span>
              {group.journal || t('authors.scope')} ·{' '}
              {t('authors.rank', { rank: group.authors.indexOf(selected) + 1 })} ·{' '}
              {t('authors.nPapersUnit', { count: selected.paperCount })}
            </span>
            <Link to={`/authors/${selected.id}`}>
              {t('authors.viewAuthorPapers')}
              <ChevronRight size={15} />
            </Link>
          </div>
          {coreRanks.map((row) => (
            <div className="analysis-line muted" key={row.journal}>
              {row.journal}
              <span>
                {t('authors.rank', { rank: row.rank })} ·{' '}
                {t('authors.nPapersUnit', { count: row.count })}
              </span>
            </div>
          ))}
        </section>
      )}
      <header className="analysis-heading">
        <h2>{t('authors.scope')}</h2>
        <span className="muted">
          {t('authors.authorTotal', { count: format(data.authorTotal) })}
        </span>
      </header>
      <AuthorDistribution
        title={t('authors.productivityTitle')}
        rows={localize(data.papersPerAuthor, 'papers')}
        highlight={bucket?.id}
      />
      <AuthorDistribution
        title={t('authors.collabTitle')}
        rows={localize(data.collabSize, 'collab')}
      />
      <AuthorDistribution title={t('authors.rolesTitle')} rows={roles} />
    </AnalysisBrowser>
  );
}
