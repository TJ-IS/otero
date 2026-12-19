import { InlineAction } from '@/components/glass/toolbar';
import { ArrowUpRight, BookOpen, Ellipsis } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useScope } from '@/components/scope-provider';
import { Link } from '@/lib/router';
import {
  GlassMenu,
  GlassMenuTrigger,
  GlassMenuContent,
  GlassMenuItem,
} from '@/components/liquid-glass/glass-menu';
import { JournalCover } from './JournalCover';

export function journalPath(journal) {
  return `/library?journal=${encodeURIComponent(journal.name)}`;
}

function JournalMenu({ journal }) {
  const { t } = useTranslation('journals');
  return (
    <GlassMenu tempo="quick">
      <GlassMenuTrigger asChild>
        <InlineAction className="journal-menu" aria-label={t('more', { name: journal.abbr })}>
          <Ellipsis size={18} aria-hidden />
        </InlineAction>
      </GlassMenuTrigger>
      <GlassMenuContent className="journal-options" align="end">
        <GlassMenuItem render={<Link to={journalPath(journal)} prefetch={false} />}>
          <BookOpen aria-hidden />
          {t('browseLibrary')}
        </GlassMenuItem>
        {journal.homepage && (
          <GlassMenuItem
            render={<a href={journal.homepage} target="_blank" rel="noopener noreferrer" />}
          >
            <ArrowUpRight aria-hidden />
            {t('homepage')}
          </GlassMenuItem>
        )}
      </GlassMenuContent>
    </GlassMenu>
  );
}

export function JournalShelf({ compact = false, counts, loading }) {
  const { t } = useTranslation('journals');
  const { journals: all } = useScope();
  const journals = compact ? all.slice(0, 6) : all;
  return (
    <ol className="journal-shelf" data-compact={compact}>
      {journals.map((journal) => {
        const count = counts?.get(journal.name);
        return (
          <li key={journal.name} className="journal-book">
            <Link
              className="journal-link"
              to={journalPath(journal)}
              prefetch={false}
              aria-label={t('openInLibrary', { name: journal.name })}
              title={compact ? journal.name : undefined}
            >
              <JournalCover abbr={journal.abbr} />
              {!compact && <h2 className="journal-title">{journal.name}</h2>}
            </Link>
            {!compact && (
              <>
                <p className="journal-publisher">{journal.publisher}</p>
                <div className="journal-actions">
                  <span className="journal-count">
                    {count == null ? !loading && t('countUnknown') : t('countLabel', { count })}
                  </span>
                  <JournalMenu journal={journal} />
                </div>
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}
