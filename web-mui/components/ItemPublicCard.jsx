import { Progress } from '@/components/glass/data';
import { Action, OptionsMenu } from '@/components/glass/actions';
import { InlineAction, ToolbarGroup, GlassButtonGroupItem } from '@/components/glass/toolbar';
import { memo, useCallback, useEffect, useId, useState } from 'react';
import { Link } from '@/lib/router';
import { useTranslation } from 'react-i18next';
import { ChevronDown, FileText, ListTree, Maximize2, SquarePen, Quote } from 'lucide-react';
import { itemTitle, UNFILED, yearOf } from '@/lib/items';
import { ArticleBody } from './ArticleBody';
import { AuthorLinks } from './AuthorLinks';

const JATS_OR_HTML_TAG = /<\/?(?:jats:)?[a-z][\w:-]*\b[^>]*>/gi;
const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeEntities(value) {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (_, entity) => {
    const key = entity.toLowerCase();
    if (NAMED_ENTITIES[key]) return NAMED_ENTITIES[key];
    if (key.startsWith('#x')) {
      const code = Number.parseInt(key.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    }
    if (key.startsWith('#')) {
      const code = Number.parseInt(key.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    }
    return '';
  });
}

export function cleanRichText(raw) {
  if (!raw) return '';
  return decodeEntities(String(raw).replace(JATS_OR_HTML_TAG, ' '))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function isDoiUrl(url, doi) {
  if (!url || !doi) return false;
  const normalized = url.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/\/$/, '');
  return normalized.toLowerCase() === doi.toLowerCase();
}

function venueValue(fields, t) {
  const raw =
    fields.publicationTitle ||
    fields.bookTitle ||
    fields.conferenceName ||
    fields.proceedingsTitle ||
    fields.repository ||
    fields.university ||
    fields.publisher ||
    '';
  if (!raw) return null;
  if (raw === UNFILED) return t('common:unfiled');
  return raw;
}

function jumpToSection(heading) {
  const reader = heading.closest('[data-reader-scroll]');
  if (!reader) return;
  const offset = heading.getBoundingClientRect().top - reader.getBoundingClientRect().top;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  reader.scrollTo({ top: reader.scrollTop + offset - 20, behavior: reduced ? 'auto' : 'smooth' });
}

export const ItemPublicCard = memo(function ItemPublicCard({
  scope,
  item,
  fulltext,
  initialAbstractOpen,
  onEdit,
  onExport,
  onOpenPdf,
}) {
  const { t } = useTranslation(['item', 'common']);
  const abstractId = useId();
  const [showAbstract, setShowAbstract] = useState(Boolean(initialAbstractOpen));
  const [sections, setSections] = useState([]);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    // Let the selected row and header paint. If the user keeps navigating,
    // unmounting cancels the expensive Markdown work before it starts.
    const timer = setTimeout(() => setSettled(true), 90);
    return () => clearTimeout(timer);
  }, []);
  const collectSections = useCallback((article) => {
    const headings = article?.querySelectorAll('h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]');
    setSections(
      Array.from(headings || [], (heading) => ({
        label: heading.textContent.trim(),
        onSelect: () => jumpToSection(heading),
      })).filter((section) => section.label),
    );
  }, []);
  if (!item) return <Progress />;

  const f = item.fields || {};
  const title = itemTitle(item, t);
  const year = yearOf(f.date);
  const doi = (f.DOI || '').trim();
  const url = (f.url || '').trim();
  const showUrl = /^https?:\/\//i.test(url) && !isDoiUrl(url, doi);
  const sourceName = showUrl ? url.split('/')[2] : '';
  const authors = item.creators || [];
  const venue = venueValue(f, t);
  const locator = [
    f.volume && `Vol. ${f.volume}`,
    f.issue && `No. ${f.issue}`,
    f.pages && `pp. ${f.pages}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const citation = [venue, year, locator].filter(Boolean).join(' · ');
  const abstract = cleanRichText(f.abstractNote);
  const foldAbstract = Boolean(
    abstract && (fulltext.format || (fulltext.loading && !fulltext.data)),
  );

  return (
    <article className="article-preview" data-item={item.key}>
      <div className="article-preview-scroll" data-reader-scroll="" tabIndex={0}>
        <div className="article-preview-copy">
          <header className="article-preview-header">
            <h2 className="article-preview-title">{title}</h2>
            {authors.length > 0 ? (
              <p className="article-preview-byline">
                <AuthorLinks creators={authors} />
              </p>
            ) : null}
            {citation ? <p className="article-preview-citation">{citation}</p> : null}
            {item.resources && (
              <p className="resource-state">
                {item.resources.pdf ? 'PDF' : t('common:scope.noPdf')} ·{' '}
                {t(item.resources.fullText ? 'common:scope.text' : 'common:scope.noText')}
              </p>
            )}
          </header>

          {doi || showUrl || foldAbstract ? (
            <div className="article-preview-links">
              {doi ? (
                <p>
                  <span className="article-preview-label">{t('field.DOI')}</span>
                  <a
                    href={`https://doi.org/${doi}`}
                    target="_blank"
                    rel="noreferrer"
                    className="break-all"
                  >
                    {doi}
                  </a>
                </p>
              ) : null}
              {showUrl ? (
                <p>
                  <a href={url} target="_blank" rel="noreferrer" className="break-all">
                    {sourceName} ↗
                  </a>
                </p>
              ) : null}
              {foldAbstract && (
                <InlineAction
                  className="metadata-toggle abstract-toggle"
                  aria-controls={abstractId}
                  aria-expanded={showAbstract}
                  onClick={() => setShowAbstract(!showAbstract)}
                >
                  {t('detail.abstract')}
                  <ChevronDown size={14} />
                </InlineAction>
              )}
            </div>
          ) : null}

          {foldAbstract && (
            <p id={abstractId} className="article-preview-abstract" hidden={!showAbstract}>
              {abstract}
            </p>
          )}
          <section className="article-preview-body" aria-label={t('detail.tabFulltext')}>
            {fulltext.format === 'plainText' && (
              <div className="article-text-heading">
                <h3>{t('detail.tabFulltext')}</h3>
                <span>{t('fulltext.plainText')}</span>
              </div>
            )}
            {!settled && fulltext.format === 'markdown' ? (
              <Progress />
            ) : (
              <ArticleBody fulltext={fulltext} contentRef={collectSections} />
            )}
          </section>
          {abstract && !foldAbstract && (
            <section className="article-summary">
              <h3>{t('detail.abstract')}</h3>
              <p className="article-preview-abstract">{abstract}</p>
            </section>
          )}
        </div>
      </div>

      <div className="article-preview-footer">
        {sections.length > 0 && (
          <OptionsMenu
            className="toc-menu"
            label={t('page.toc')}
            icon={<ListTree size={17} />}
            items={sections}
          />
        )}
        {(onExport || onOpenPdf || onEdit) && (
          <ToolbarGroup aria-label={t('common:moreActions')}>
            {onExport && (
              <GlassButtonGroupItem
                className="export-menu"
                title={t('common:cite')}
                aria-label={t('common:cite')}
                onClick={() => onExport('bibtex')}
              >
                <Quote size={16} />
                <span className="export-label">{t('common:cite')}</span>
              </GlassButtonGroupItem>
            )}
            {onOpenPdf && (
              <GlassButtonGroupItem
                className="pdf-action"
                onClick={onOpenPdf}
                aria-label="PDF"
                title="PDF"
              >
                <FileText size={16} />
                <span>PDF</span>
              </GlassButtonGroupItem>
            )}
            {onEdit && (
              <GlassButtonGroupItem
                aria-label={t('common:editRecord')}
                title={t('common:editRecord')}
                className="edit-record"
                onClick={onEdit}
              >
                <SquarePen size={16} />
                <span className="edit-label">{t('common:editRecord')}</span>
              </GlassButtonGroupItem>
            )}
          </ToolbarGroup>
        )}
        <Action compact asChild title={t('detail.openDedicated')} className="expand-reader">
          <Link to={`/items/${item.key}${scope ? `?scope=${scope}` : ''}`} prefetch={false}>
            <Maximize2 size={16} />
          </Link>
        </Action>
      </div>
    </article>
  );
});
