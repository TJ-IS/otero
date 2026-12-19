import { InlineAction } from '@/components/glass/toolbar';
import { DataPanel } from '@/components/glass/data';
import { useScope } from '@/components/scope-provider';
import { ArticleImage, articleImageUrl } from './ArticleImage';
import { GlassTabs } from '@/components/liquid-glass/glass-tabs';
import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Image as ImageIcon, Table2, Sigma, BarChart3, Quote, List } from 'lucide-react';
import DOMPurify from 'dompurify';

function AssetCard({ imgUrl, caption, pageIdx, onPreview, children }) {
  const { t } = useTranslation('item');
  const { scope } = useScope();
  const src = articleImageUrl(imgUrl, scope.code);
  return (
    <DataPanel className="asset-card rounded-2xl">
      <figure>
        {src ? (
          <InlineAction className="asset-preview" onClick={() => onPreview?.(src, caption)}>
            <ArticleImage src={src} alt={caption} />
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

export function ArticleAssets({ structure, assetTab, setAssetTab, openPreview }) {
  const { t } = useTranslation('item');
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
  }, [assetTabs, assetTab, setAssetTab]);

  if (!assetTabs.length) return null;
  return (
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

        {(assetTab === 'figures' || assetTab === 'charts') && (
          <section className="asset-panel">
            <div className="asset-grid">
              {(assetTab === 'figures' ? figures : charts).map((asset) => (
                <AssetCard
                  key={asset.id}
                  imgUrl={asset.imgUrl}
                  caption={asset.caption}
                  pageIdx={asset.pageIdx}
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
  );
}
