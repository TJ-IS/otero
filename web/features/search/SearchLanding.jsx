import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen, ChevronRight, FileText, X } from 'lucide-react';
import { useScope } from '@/components/scope-provider';
import { Link, useNavigate } from '@/lib/router';
import { GlassSearch } from '@/components/liquid-glass/glass-search';
import { searchGlass } from '@/components/glass/materials';
import { Action } from '@/components/glass/actions';
import { JournalCover } from '@/features/journals/JournalCover';
import { journalPath, JournalShelf } from '@/features/journals/JournalShelf';

function Spotlight({ onSubmit, onClear, focus }) {
  const { journals } = useScope();
  const journalItems = journals.map((journal) => ({
    value: journalPath(journal),
    label: journal.name,
    description: journal.abbr,
    keywords: [journal.abbr],
    icon: <JournalCover abbr={journal.abbr} />,
  }));

  const { t } = useTranslation(['library', 'common']);
  const navigate = useNavigate();
  const host = useRef(null);
  const [query, setQuery] = useState('');
  const [layer, setLayer] = useState(null);
  const term = query.trim();

  useEffect(() => {
    if (focus || window.matchMedia('(min-width: 768px) and (hover: hover)').matches) {
      host.current.querySelector('input')?.focus({ preventScroll: true });
    }
  }, [focus]);

  return (
    <div
      ref={host}
      role="search"
      className="spotlight-bar"
      onKeyDownCapture={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) event.stopPropagation();
      }}
    >
      <GlassSearch
        className="spotlight"
        label={t('search.heading')}
        placeholder={layer === 'journals' ? t('search.journalPrompt') : t('search.prompt')}
        tempo="quick"
        {...searchGlass}
        empty={term ? t('search.noJournals') : t('search.prompt')}
        onQueryChange={setQuery}
        onLayerChange={setLayer}
        layers={[
          {
            value: 'articles',
            label: t('search.articles'),
            icon: <FileText />,
            items: term
              ? [{ value: 'fulltext', label: term, description: t('search.fullTextAction') }]
              : [],
          },
          {
            value: 'journals',
            label: t('common:nav.journals'),
            icon: <BookOpen />,
            items: term || layer === 'journals' ? journalItems : [],
          },
        ]}
        onAction={(item, source) => {
          if (source.value === 'articles') onSubmit(term);
          else navigate(item.value);
        }}
      />
      {(query || layer) && (
        <Action compact className="spotlight-clear" title={t('search.clear')} onClick={onClear}>
          <X aria-hidden />
        </Action>
      )}
    </div>
  );
}

export function SearchLanding({ onSubmit, focus }) {
  const { t } = useTranslation(['library', 'journals']);
  const [reset, setReset] = useState(0);
  return (
    <div className="search-page search-landing">
      <div className="search-center">
        <h1>{t('search.heading')}</h1>
        <Spotlight
          key={reset}
          focus={focus || reset > 0}
          onSubmit={onSubmit}
          onClear={() => setReset((version) => version + 1)}
        />
        <section className="search-journals">
          <header>
            <h2>{t('journals:browse')}</h2>
            <Link to="/journals" className="all-journals">
              {t('journals:seeAll')}
              <ChevronRight size={15} aria-hidden />
            </Link>
          </header>
          <JournalShelf compact />
        </section>
      </div>
    </div>
  );
}
