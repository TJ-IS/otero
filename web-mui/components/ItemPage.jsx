'use client';

import { InlineAction, ToolbarGroup, GlassButtonGroupItem } from '@/components/glass/toolbar';
import { DataPanel, Status, Progress, EmptyState, ErrorState } from '@/components/glass/data';
import { Action, OptionsMenu } from '@/components/glass/actions';
import { ArticleImage, ImageLightbox } from './ArticleImage';
import { GlassTabs } from '@/components/liquid-glass/glass-tabs';
import { toast } from '@ui-sdk/core/toast';
import { copyText } from '@/lib/clipboard';
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, Link } from '@/lib/router';
import { useTranslation } from 'react-i18next';
import {
  Ellipsis,
  ChevronDown,
  ArrowLeft,
  BookOpen,
  ExternalLink,
  Copy,
  Check,
  FileText,
  Image as ImageIcon,
  Table2,
  Sigma,
  BarChart3,
  Quote,
  List,
  Sparkles,
} from 'lucide-react';
import DOMPurify from 'dompurify';
import { api } from '@/api/client';
import { useAsync } from '@/hooks/useAsync';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useFulltext } from '@/hooks/useFulltext';
import { usePageMeta } from '@/hooks/usePageMeta';
import { isPdfAttachment, itemTitle, UNFILED, creatorsList, yearOf } from '@/lib/items';
import { scholarlyArticleJsonLd, truncateMeta } from '@/lib/seo';
import { AuthorLinks } from './AuthorLinks';
import { ArticleBody } from './ArticleBody';
import { headingId } from '@/lib/fulltext';
import { cleanRichText } from './ItemPublicCard';
import { CitationExport } from './CitationExport';
import { PageActions } from '@/components/page-actions';
import { useScope } from './scope-provider';
import { useAuth } from '@/contexts/AuthContext';
import { ReaderToc } from './ReaderToc';
import { scrollToReference } from './CitationRef';

const ChatPanel = lazy(() => import('./ChatPanel').then((m) => ({ default: m.ChatPanel })));

/** Drop OCR noise from publisher stamp (single letters, JSTOR boilerplate fragments). */
function cleanStampLines(lines = []) {
  const cleaned = lines
    .map((l) => String(l).replace(/\s+/g, ' ').trim())
    .filter((l) => {
      if (!l || l.length < 12) return false;
      if (/^(mis|j|rc|jstor|mis quarterly|research article)$/i.test(l)) return false;
      if (/collaborating with jstor/i.test(l)) return false;
      if (/^this content downloaded/i.test(l)) return false;
      if (/^all use subject to/i.test(l)) return false;
      return true;
    });
  // Prefer the citation-like line (contains Vol./pp./year); keep at most 2 lines.
  const citation = cleaned.filter((l) => /\bVol\.?\s*\d+/i.test(l) || /\bpp\.?\s*\d/i.test(l));
  if (citation.length) return citation.slice(0, 2);
  return cleaned.slice(0, 2);
}

function StateBadge({ state }) {
  const { t } = useTranslation('item');
  const map = {
    idle: 'secondary',
    pending: 'secondary',
    running: 'secondary',
    converting: 'secondary',
    done: 'default',
    failed: 'destructive',
  };
  return (
    <Status variant={map[state] || 'secondary'}>
      {t(`fulltextStatus.${state}`, { defaultValue: state })}
    </Status>
  );
}

function AssetCard({ imgUrl, caption, pageIdx, onPreview, children }) {
  const { t } = useTranslation('item');
  return (
    <DataPanel className="asset-card rounded-2xl">
      <figure>
        {imgUrl ? (
          <InlineAction className="asset-preview" onClick={() => onPreview?.(imgUrl, caption)}>
            <ArticleImage src={imgUrl} alt={caption} />
          </InlineAction>
        ) : null}
        {children}
        <figcaption className="asset-caption">
          {caption ? <p className="asset-caption-text">{caption}</p> : null}
          {Number.isInteger(pageIdx) && <p>{t('fulltext.pageN', { n: pageIdx + 1 })}</p>}
        </figcaption>
      </figure>
    </DataPanel>
  );
}

function SafeExtractedTable({ html }) {
  const safeHtml = useMemo(
    () =>
      DOMPurify.sanitize(html, {
        USE_PROFILES: { html: true },
        ALLOWED_TAGS: [
          'table',
          'thead',
          'tbody',
          'tfoot',
          'tr',
          'th',
          'td',
          'caption',
          'colgroup',
          'col',
          'br',
          'span',
          'strong',
          'em',
          'sup',
          'sub',
        ],
        ALLOWED_ATTR: ['colspan', 'rowspan', 'scope'],
      }),
    [html],
  );

  return (
    <div
      className="extracted-table fulltext-prose"
      dangerouslySetInnerHTML={{ __html: safeHtml }}
    />
  );
}

function MetaRow({ label, children }) {
  if (children == null || children === '') return null;
  return (
    <div className="meta-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export const ItemPage = memo(function ItemPage({ initialItem, initialScope }) {
  const { scope } = useScope();
  const { t } = useTranslation(['item', 'common']);
  const { key } = useParams();
  const { isAuthenticated, ready } = useAuth();
  const narrowReader = useMediaQuery('(max-width: 400px)');
  const [showDetails, setShowDetails] = useState(false);
  const [exportFormat, setExportFormat] = useState(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMounted, setChatMounted] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pdfOpening, setPdfOpening] = useState(false);
  const [assetTab, setAssetTab] = useState('figures');
  const [pendingRefId, setPendingRefId] = useState(null);
  const [outline, setOutline] = useState([]);
  const [lightbox, setLightbox] = useState({ open: false, src: '', alt: '' });

  const {
    data: item,
    error: itemError,
    loading: itemLoading,
  } = useAsync((signal) => api.getItem(key, { signal }), [key], {
    initialData: initialScope === scope.code && initialItem?.key === key ? initialItem : null,
  });
  const { data: attachments } = useAsync(
    (signal) => api.getItemAttachments(key, { signal }),
    [key],
    { enabled: isAuthenticated },
  );
  const fulltext = useFulltext(key, scope.code);
  const { data: row, active: isActive, state } = fulltext;
  const prefetchStructure = ready && state === 'loading' && item?.resources?.fullText;
  const {
    data: structureData,
    loading: fetchingStructure,
    refresh: refreshStructure,
  } = useAsync(
    (signal) => api.getFulltextStructure(key, { signal, scope: scope.code }),
    [key, scope.code],
    { enabled: state === 'done' || Boolean(prefetchStructure) },
  );
  // The first completed version belongs to the parallel request. A later
  // replacement can go straight from done to done without a polling state.
  const completed = useRef(null);
  useEffect(() => {
    const previous = completed.current;
    completed.current = state === 'done' ? row?.completedAt : null;
    if (previous && completed.current && previous !== completed.current) refreshStructure();
  }, [state, row?.completedAt, refreshStructure]);
  const structure = state === 'done' ? structureData : null;
  const structureLoading = state === 'done' && fetchingStructure;

  const seoTitle = item
    ? t('common:seo.itemTitle', { title: itemTitle(item, t) })
    : t('common:seo.siteTitle');
  const seoDescription = item
    ? truncateMeta(
        item.fields?.abstractNote ||
          [creatorsList(item.creators), item.fields?.publicationTitle, yearOf(item.fields?.date)]
            .filter(Boolean)
            .join(' · ') ||
          itemTitle(item, t),
      )
    : t('common:seo.siteDescription');
  usePageMeta({
    title: seoTitle,
    description: seoDescription,
    canonicalPath: key ? `/items/${key}` : '/',
    robots: !itemLoading && (itemError || !item) ? 'noindex, follow' : 'index, follow',
    ogType: 'article',
    jsonLd: item ? scholarlyArticleJsonLd(item) : null,
  });

  const copyLink = useCallback(() => {
    copyText(window.location.href)
      .then(() => {
        setCopied(true);
        toast.success(t('page.linkCopied'));
        setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => toast.error(t('common:copyFailed')));
  }, [t]);

  const collectHeadings = useCallback(
    (article) => {
      if (!article || !structure?.outline?.length) return setOutline([]);
      const targets = new Map();
      const headings = article.querySelectorAll('h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]');
      for (const heading of headings) {
        if (!targets.has(heading.id)) targets.set(heading.id, []);
        targets.get(heading.id).push(heading);
      }
      setOutline(
        structure.outline.flatMap((entry) => {
          const target = targets.get(headingId(entry.text))?.shift();
          return target ? [{ ...entry, target }] : [];
        }),
      );
    },
    [structure?.outline],
  );

  const onCiteJump = useCallback((refId) => {
    setAssetTab('references');
    setPendingRefId(refId);
  }, []);

  useEffect(() => {
    if (!pendingRefId || assetTab !== 'references') return;
    const id = pendingRefId;
    let cancelled = false;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const raf = requestAnimationFrame(() => {
      if (cancelled) return;
      if (!scrollToReference(id, reduceMotion)) {
        requestAnimationFrame(() => {
          if (cancelled) return;
          scrollToReference(id, reduceMotion);
          setPendingRefId(null);
        });
        return;
      }
      setPendingRefId(null);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [pendingRefId, assetTab]);

  const openPreview = useCallback((src, alt) => {
    setLightbox({ open: true, src, alt: alt || '' });
  }, []);

  const hasPdf = isAuthenticated && (attachments || []).some(isPdfAttachment);
  const citeInMenu = hasPdf && narrowReader;

  const openPdf = useCallback(async () => {
    if (!key || pdfOpening) return;
    setPdfOpening(true);
    try {
      const result = await api.getItemPdfUrl(key);
      const url = result.absoluteUrl || result.url;
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      toast.error(t('common:loadFailed', { message: err.message }));
    } finally {
      setPdfOpening(false);
    }
  }, [key, pdfOpening, t]);

  const stampLines = useMemo(
    () => cleanStampLines(structure?.publisherStamp?.lines),
    [structure?.publisherStamp?.lines],
  );

  const figures = useMemo(() => structure?.figures || [], [structure]);
  const tables = useMemo(() => structure?.tables || [], [structure]);
  const equations = useMemo(() => structure?.equations || [], [structure]);
  const charts = useMemo(() => structure?.charts || [], [structure]);
  const references = useMemo(() => structure?.references || [], [structure]);
  const footnotes = useMemo(() => structure?.footnotes || [], [structure]);

  const assetTabs = useMemo(() => {
    const tabs = [];
    if (figures.length)
      tabs.push({
        id: 'figures',
        label: t('page.figures'),
        count: figures.length,
        icon: ImageIcon,
      });
    if (charts.length)
      tabs.push({ id: 'charts', label: t('page.charts'), count: charts.length, icon: BarChart3 });
    if (tables.length)
      tabs.push({ id: 'tables', label: t('page.tables'), count: tables.length, icon: Table2 });
    if (equations.length)
      tabs.push({
        id: 'equations',
        label: t('page.equations'),
        count: equations.length,
        icon: Sigma,
      });
    if (references.length)
      tabs.push({
        id: 'references',
        label: t('page.references'),
        count: references.length,
        icon: Quote,
      });
    if (footnotes.length)
      tabs.push({
        id: 'footnotes',
        label: t('page.footnotes'),
        count: footnotes.length,
        icon: List,
      });
    return tabs;
  }, [figures, charts, tables, equations, references, footnotes, t]);

  useEffect(() => {
    if (assetTabs.length && !assetTabs.some((tab) => tab.id === assetTab)) {
      setAssetTab(assetTabs[0].id);
    }
  }, [assetTabs, assetTab]);

  if (itemLoading) return <Progress />;

  if (itemError) {
    return (
      <div className="page">
        <ErrorState
          message={t('common:loadFailed', { message: itemError.message })}
          action={
            <Action size="sm" asChild>
              <Link to="/library">
                <ArrowLeft className="size-4" />
                {t('common:backToLibrary')}
              </Link>
            </Action>
          }
        />
      </div>
    );
  }

  if (!item) {
    return (
      <div className="page">
        <EmptyState
          icon={FileText}
          title={t('page.notFound')}
          action={
            <Action size="sm" asChild>
              <Link to="/library">{t('common:backToLibrary')}</Link>
            </Action>
          }
        />
      </div>
    );
  }

  const title = itemTitle(item, t);
  const typeLabel =
    t(`item:type.${item.itemType}`, { defaultValue: item.itemType }) || item.itemType;
  const authors = item.creators || [];
  const doi = item.fields?.DOI || structure?.publisherStamp?.doi || '';
  const url = item.fields?.url;
  const f = item.fields || {};

  return (
    <div className="reading-page item-page">
      <CitationExport itemKey={key} format={exportFormat} onChange={setExportFormat} />
      <PageActions>
        <ToolbarGroup aria-label={t('common:moreActions')}>
          {hasPdf && (
            <GlassButtonGroupItem
              className="pdf-action"
              aria-label="PDF"
              onClick={openPdf}
              disabled={pdfOpening}
            >
              <BookOpen aria-hidden />
              PDF
            </GlassButtonGroupItem>
          )}
          {!citeInMenu && (
            <GlassButtonGroupItem
              className="reader-cite"
              onClick={() => setExportFormat('bibtex')}
              aria-label={t('common:cite')}
              title={t('common:cite')}
            >
              <Quote />
              <span>{t('common:cite')}</span>
            </GlassButtonGroupItem>
          )}
        </ToolbarGroup>
        <Action
          type="button"
          compact
          onClick={() => {
            setChatMounted(true);
            setChatOpen(!chatOpen);
          }}
          className="chat-launcher"
          aria-label={t('chat.title')}
          title={t('chat.title')}
          aria-expanded={chatOpen}
          aria-controls="item-assistant-panel"
        >
          <Sparkles className="size-4" />
        </Action>
        {chatMounted && (
          <Suspense fallback={<Progress />}>
            <ChatPanel itemKey={key} open={chatOpen} setOpen={setChatOpen} />
          </Suspense>
        )}
        <OptionsMenu
          label={t('common:moreActions')}
          icon={<Ellipsis size={18} />}
          items={[
            ...(citeInMenu
              ? [
                  {
                    label: t('common:cite'),
                    icon: <Quote />,
                    onSelect: () => setExportFormat('bibtex'),
                  },
                ]
              : []),
            ...(doi
              ? [
                  {
                    label: 'DOI',
                    icon: <ExternalLink />,
                    onSelect: () =>
                      window.open(`https://doi.org/${doi}`, '_blank', 'noopener,noreferrer'),
                  },
                ]
              : []),
            { label: t('page.copyLink'), icon: copied ? <Check /> : <Copy />, onSelect: copyLink },
          ]}
        />
      </PageActions>

      <div className="item-layout">
        {!structureLoading && outline.length > 0 && (
          <aside className="item-toc">
            <ReaderToc chatOpen={chatOpen} outline={outline} />
          </aside>
        )}
        <article className="item-main">
          <header className="item-header">
            <div className="item-venue">
              {f.publicationTitle && f.publicationTitle !== UNFILED ? (
                <Link
                  to={`/library?journal=${encodeURIComponent(item.resources?.journal || f.publicationTitle)}`}
                >
                  {f.publicationTitle}
                </Link>
              ) : (
                typeLabel
              )}
              {yearOf(f.date) && <time>{yearOf(f.date)}</time>}
              {item.resources && (
                <span>{item.resources.pdf ? 'PDF' : t('common:scope.noPdf')}</span>
              )}
            </div>
            <h1>{title}</h1>
            {authors.length > 0 && (
              <div className="item-byline">
                <AuthorLinks creators={authors} />
              </div>
            )}
            <InlineAction
              className="metadata-toggle"
              aria-expanded={showDetails}
              aria-controls="item-details"
              onClick={() => setShowDetails(!showDetails)}
            >
              {t('common:details')}
              <ChevronDown size={14} />
            </InlineAction>
          </header>
          <section id="item-details" hidden={!showDetails} className="item-metadata">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <Status variant="secondary">{typeLabel}</Status>
              {!fulltext.error && state !== 'loading' && <StateBadge state={state} />}
              {structure?.pageCount > 0 && (
                <span className="meta-text">
                  {t('fulltext.pagesShort', { count: structure.pageCount })}
                </span>
              )}
            </div>
            <dl className="group-content">
              <MetaRow label={t('field.publicationTitle')}>
                {f.publicationTitle === UNFILED && stampLines[0] ? (
                  <span>
                    <span className="meta-muted">{t('common:unfiled')}</span>
                    <span className="meta-separator">·</span>
                    <span title={t('detail.stampFromMineru')}>{stampLines[0]}</span>
                  </span>
                ) : f.publicationTitle === UNFILED ? (
                  t('common:unfiled')
                ) : (
                  f.publicationTitle
                )}
              </MetaRow>
              <MetaRow label={t('detail.volumeIssuePages')}>
                {[
                  f.volume && `Vol. ${f.volume}`,
                  f.issue && `No. ${f.issue}`,
                  f.pages && `pp. ${f.pages}`,
                ]
                  .filter(Boolean)
                  .join(' · ') || null}
              </MetaRow>
              <MetaRow label={t('field.date')}>{f.date}</MetaRow>
              <MetaRow label={t('field.DOI')}>
                {doi ? (
                  <a
                    href={`https://doi.org/${doi}`}
                    target="_blank"
                    rel="noreferrer"
                    className="break-all"
                  >
                    {doi}
                  </a>
                ) : null}
              </MetaRow>
              <MetaRow label={t('field.url')}>
                {url ? (
                  <a href={url} target="_blank" rel="noreferrer" className="inline-link break-all">
                    {url} <ExternalLink className="size-3 shrink-0" />
                  </a>
                ) : null}
              </MetaRow>
              <MetaRow label={t('field.ISSN')}>{f.ISSN}</MetaRow>
              <MetaRow label={t('field.language')}>{f.language}</MetaRow>
              {stampLines.length > 0 && f.publicationTitle !== UNFILED && (
                <MetaRow label={t('detail.stamp')}>
                  <ul className="meta-list">
                    {stampLines.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                </MetaRow>
              )}
            </dl>
          </section>

          {f.abstractNote && (
            <section className="reading-surface item-abstract">
              <h2>{t('detail.abstract')}</h2>
              <p>{cleanRichText(f.abstractNote)}</p>
            </section>
          )}

          {/* MinerU assets — tabbed gallery in main flow */}
          {structureLoading && <Progress label={t('page.loadingStructure')} />}

          {!structureLoading && assetTabs.length > 0 && (
            <section className="asset-section">
              <div className="asset-section-heading">
                <h2 className="section-title">{t('page.assets')}</h2>
                <span className="meta-text">
                  {[
                    figures.length && t('page.nFigures', { count: figures.length }),
                    tables.length && t('page.nTables', { count: tables.length }),
                    equations.length && t('page.nEquations', { count: equations.length }),
                    references.length && t('page.nReferences', { count: references.length }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              <div className="switcher assetTab">
                <div className="segments">
                  <GlassTabs
                    aria-label={t('page.assets')}
                    value={assetTab}
                    onValueChange={setAssetTab}
                    options={assetTabs.map((entry) => ({
                      value: entry.id,
                      icon: <entry.icon />,
                      label: `${entry.label} ${entry.count}`,
                    }))}
                  />
                </div>

                {assetTab === 'figures' && (
                  <section className="asset-panel">
                    <div className="asset-grid">
                      {figures.map((fig) => (
                        <AssetCard
                          key={fig.id}
                          imgUrl={fig.imgUrl}
                          caption={fig.caption}
                          pageIdx={fig.pageIdx}
                          onPreview={openPreview}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {assetTab === 'charts' && (
                  <section className="asset-panel">
                    <div className="asset-grid">
                      {charts.map((c) => (
                        <AssetCard
                          key={c.id}
                          imgUrl={c.imgUrl}
                          caption={c.caption}
                          pageIdx={c.pageIdx}
                          onPreview={openPreview}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {assetTab === 'tables' && (
                  <section className="asset-panel">
                    <div className="asset-stack">
                      {tables.map((tbl) => (
                        <AssetCard
                          key={tbl.id}
                          imgUrl={tbl.imgUrl}
                          caption={tbl.caption}
                          pageIdx={tbl.pageIdx}
                          onPreview={openPreview}
                        >
                          {tbl.html && <SafeExtractedTable html={tbl.html} />}
                        </AssetCard>
                      ))}
                    </div>
                  </section>
                )}

                {assetTab === 'equations' && (
                  <section className="asset-panel">
                    <div className="asset-stack">
                      {equations.map((e) => (
                        <AssetCard
                          key={e.id}
                          imgUrl={e.imgUrl}
                          caption={e.text}
                          pageIdx={e.pageIdx}
                          onPreview={openPreview}
                        >
                          {!e.imgUrl && e.text && (
                            <pre className="px-3 py-2 text-xs whitespace-pre-wrap font-mono overflow-x-auto">
                              {e.text}
                            </pre>
                          )}
                        </AssetCard>
                      ))}
                    </div>
                  </section>
                )}

                {assetTab === 'references' && (
                  <section className="asset-panel">
                    <ol className="reference-list">
                      {references.map((r) => (
                        <li key={r.id} id={`ref-${r.id}`} className="reference-item">
                          <span>{r.text}</span>
                          {Number.isInteger(r.pageIdx) && (
                            <span className="reference-page">p.{r.pageIdx + 1}</span>
                          )}
                        </li>
                      ))}
                    </ol>
                  </section>
                )}

                {assetTab === 'footnotes' && (
                  <section className="asset-panel">
                    <ul className="footnote-list">
                      {footnotes.map((n) => (
                        <li key={n.id} className="reference-item">
                          <span>{n.text}</span>
                          {Number.isInteger(n.pageIdx) && (
                            <span className="reference-page">p.{n.pageIdx + 1}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            </section>
          )}

          <hr />

          {/* Full text */}
          <section className="reading-surface item-fulltext">
            <div className="flex items-center justify-between gap-2">
              <h2>
                <FileText className="size-3.5" /> {t('detail.tabFulltext')}
              </h2>
              {fulltext.format === 'plainText' && (
                <span className="meta-text">{t('fulltext.plainText')}</span>
              )}
              {isActive && row?.totalPages > 0 && (
                <span className="meta-text">
                  {t('fulltext.pages', {
                    extracted: row.extractedPages ?? 0,
                    total: row.totalPages,
                  })}
                </span>
              )}
            </div>
            <ArticleBody
              fulltext={fulltext}
              contentRef={collectHeadings}
              references={references}
              onCiteJump={onCiteJump}
            />
          </section>
        </article>
      </div>

      <ImageLightbox
        src={lightbox.src}
        alt={lightbox.alt}
        open={lightbox.open}
        onOpenChange={(open) => setLightbox((s) => ({ ...s, open }))}
      />
    </div>
  );
});
