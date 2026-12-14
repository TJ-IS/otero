'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen, ChevronRight, FileText, X } from 'lucide-react';
import { JOURNAL_META } from '@/lib/journal-meta';
import { Link, useNavigate } from '@/lib/router';
import { GlassSearch } from './liquid-glass/glass-search';
import { GlassButtonGroupItem } from './liquid-glass/glass-button-group';
import { Action } from './glass/actions';
import { JournalCover } from './JournalCover';
import { journalPath, JournalShelf } from './JournalShelf';

const journalItems = JOURNAL_META.map((journal) => ({
  value: journalPath(journal),
  label: journal.name,
  description: journal.abbr,
  keywords: [journal.abbr],
  icon: <JournalCover abbr={journal.abbr} />,
}));

const optics = {
  shadow: 0.66,
  shadowSoftness: 2.4,
  shadowOffset: 0.94,
  dark: { tintColor: '#343437', tint: 0.88 },
};

function Spotlight({ onSubmit, onClear, focus }) {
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
        optics={optics}
        tint={0.84}
        blur={12}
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
            <GlassButtonGroupItem asChild data-inline-action="" className="all-journals">
              <Link to="/journals">
                {t('journals:seeAll')}
                <ChevronRight size={15} aria-hidden />
              </Link>
            </GlassButtonGroupItem>
          </header>
          <JournalShelf compact />
        </section>
      </div>
    </div>
  );
}
