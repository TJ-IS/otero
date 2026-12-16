import { DataGrid, Status, TintLayer } from '@/components/glass/data';
import { Action } from '@/components/glass/actions';
import { toast } from '@/components/liquid-glass/glass-toast';
import { copyText } from '@/lib/clipboard';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy } from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePageMeta } from '@/hooks/usePageMeta';
import { webApiJsonLd } from '@/lib/seo';
import { PageHeader } from '@/components/PageHeader';

const ENDPOINTS = [
  {
    id: 'scopes',
    endpointKey: 'scopes',
    method: 'GET',
    path: '/api/open/v1/scopes',
    curl: 'curl "$BASE/api/open/v1/scopes"',
  },
  {
    id: 'journals',
    endpointKey: 'journals',
    method: 'GET',
    path: '/api/open/v1/journals',
    curl: 'curl "$BASE/api/open/v1/journals?scope=ft50"',
  },
  {
    id: 'articles',
    endpointKey: 'articles',
    method: 'GET',
    path: '/api/open/v1/articles',
    query: 'q, page, pageSize, journal|journals, year, yearFrom, yearTo, type',
    curl: 'curl "$BASE/api/open/v1/articles?scope=utd24&resources=1&q=blockchain&yearFrom=2018&yearTo=2022&page=1&pageSize=20"',
  },
  {
    id: 'articles-export',
    endpointKey: 'exportArticles',
    method: 'GET',
    path: '/api/open/v1/articles/export',
    query: 'format=bibtex|ris, q, journal|journals, year, yearFrom, yearTo, type',
    curl: 'curl -OJ "$BASE/api/open/v1/articles/export?q=platform&format=bibtex"',
  },
  {
    id: 'facets',
    endpointKey: 'facets',
    method: 'GET',
    path: '/api/open/v1/facets',
    query: 'q, journal|journals, year, yearFrom, yearTo, type',
    curl: 'curl "$BASE/api/open/v1/facets?q=platform&yearFrom=2020"',
  },
  {
    id: 'authors',
    endpointKey: 'authors',
    method: 'GET',
    path: '/api/open/v1/authors',
    query: 'q (required), page, pageSize, journal|journals, year, yearFrom, yearTo, type',
    curl: 'curl "$BASE/api/open/v1/authors?q=Smith&page=1&pageSize=20"',
  },
  {
    id: 'author-items',
    endpointKey: 'authorItems',
    method: 'GET',
    path: '/api/open/v1/authors/:id/items',
    query: 'page, pageSize, journal|journals, year, yearFrom, yearTo, type',
    curl: 'curl "$BASE/api/open/v1/authors/42/items?page=1&pageSize=20"',
  },
  {
    id: 'search',
    endpointKey: 'search',
    method: 'GET',
    path: '/api/open/v1/search',
    query: 'q (required), page, pageSize, + filters',
    curl: 'curl "$BASE/api/open/v1/search?q=platform&page=1&pageSize=10"',
  },
  {
    id: 'by-doi',
    endpointKey: 'doiItem',
    method: 'GET',
    path: '/api/open/v1/items/by-doi',
    query: 'doi',
    curl: 'curl --get "$BASE/api/open/v1/items/by-doi" --data-urlencode "doi=10.1234/example"',
  },
  {
    id: 'by-doi-md',
    endpointKey: 'doiMarkdown',
    method: 'GET',
    path: '/api/open/v1/items/by-doi/markdown',
    query: 'doi',
    curl: 'curl --get "$BASE/api/open/v1/items/by-doi/markdown" --data-urlencode "doi=10.1234/example"',
  },
  {
    id: 'by-doi-pdf',
    endpointKey: 'doiPdf',
    method: 'GET',
    path: '/api/open/v1/items/by-doi/pdf-url',
    query: 'doi',
    curl: 'curl --get "$BASE/api/open/v1/items/by-doi/pdf-url" --data-urlencode "doi=10.1234/example"',
  },
  {
    id: 'by-key',
    endpointKey: 'item',
    method: 'GET',
    path: '/api/open/v1/items/:key',
    curl: 'curl "$BASE/api/open/v1/items/ABCD1234"',
  },
  {
    id: 'by-key-md',
    endpointKey: 'itemMarkdown',
    method: 'GET',
    path: '/api/open/v1/items/:key/markdown',
    curl: 'curl "$BASE/api/open/v1/items/ABCD1234/markdown"',
  },
  {
    id: 'by-key-pdf',
    endpointKey: 'itemPdf',
    method: 'GET',
    path: '/api/open/v1/items/:key/pdf-url',
    curl: 'curl "$BASE/api/open/v1/items/ABCD1234/pdf-url"',
  },
  {
    id: 'by-key-structure',
    endpointKey: 'itemStructure',
    method: 'GET',
    path: '/api/open/v1/items/:key/structure',
    curl: 'curl "$BASE/api/open/v1/items/ABCD1234/structure"',
  },
  {
    id: 'by-key-export',
    endpointKey: 'itemExport',
    method: 'GET',
    path: '/api/open/v1/items/:key/export',
    query: 'format=bibtex|ris',
    curl: 'curl "$BASE/api/open/v1/items/ABCD1234/export?format=ris"',
  },
  {
    id: 'stats-overview',
    endpointKey: 'statsOverview',
    method: 'GET',
    path: '/api/open/v1/stats/overview',
    curl: 'curl "$BASE/api/open/v1/stats/overview"',
  },
  {
    id: 'stats-timeline',
    endpointKey: 'statsTimeline',
    method: 'GET',
    path: '/api/open/v1/stats/timeline',
    query: 'q, journal|journals, year, yearFrom, yearTo, type',
    curl: 'curl "$BASE/api/open/v1/stats/timeline?journal=MIS%20Quarterly"',
  },
  {
    id: 'skill',
    endpointKey: 'skill',
    method: 'GET',
    path: '/api/open/v1/SKILL.md',
    curl: 'curl "$BASE/api/open/v1/SKILL.md"',
  },
];

function CodeBlock({ children, className }) {
  return <pre className={cn('code', className)}>{children}</pre>;
}

function DocsNavigation() {
  const { t } = useTranslation('docs');
  const nav = useRef(null);
  const [active, setActive] = useState('api-intro');
  useEffect(() => {
    const sections = Array.from(nav.current.querySelectorAll('a'), (link) =>
      document.getElementById(link.hash.slice(1)),
    );
    const bar = document.querySelector('.command-bar');
    function update() {
      const top = bar.getBoundingClientRect().bottom + 16;
      const current = sections.findLast((section) => section.getBoundingClientRect().top <= top);
      setActive(current?.id || 'api-intro');
    }
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, []);

  const links = [
    ['api-intro', t('nav.api')],
    ['api-filters', t('api.filterTitle')],
    ['api-endpoints', t('api.endpointsTitle')],
    ...ENDPOINTS.map((entry) => [
      `endpoint-${entry.id}`,
      <code key={entry.id}>{entry.path.replace('/api/open/v1', '')}</code>,
    ]),
  ];
  return (
    <nav ref={nav} className="docs-nav" aria-label={t('api.endpointsTitle')}>
      {links.map(([id, label]) => (
        <a
          key={id}
          href={`#${id}`}
          aria-current={id === active ? 'location' : undefined}
          data-glass-host={id === active ? '' : undefined}
        >
          {id === active && <TintLayer selected />}
          {label}
        </a>
      ))}
    </nav>
  );
}

export function OpenApiDocsPage() {
  const { t } = useTranslation(['docs', 'common']);
  const [base, setBase] = useState('');

  useEffect(() => {
    setBase(window.location.origin);
  }, []);

  usePageMeta({
    title: t('common:seo.docsApiTitle'),
    description: t('common:seo.docsApiDescription'),
    canonicalPath: '/docs/api',
    jsonLd: webApiJsonLd(),
  });

  const filterRows = useMemo(
    () => [
      { param: 'scope', descKey: 'filterScope' },
      { param: 'resources', descKey: 'filterResources' },
      { param: 'journal', descKey: 'filterJournal' },
      { param: 'journals', descKey: 'filterJournals' },
      { param: 'year', descKey: 'filterYear' },
      { param: 'yearFrom / yearTo', descKey: 'filterYearRange' },
      { param: 'type', descKey: 'filterType' },
    ],
    [],
  );

  const handleCopyCurl = async (curl) => {
    const text = curl.replaceAll('$BASE', base);
    try {
      await copyText(text);
      toast.success(t('api.copiedCurl'));
    } catch {
      toast.error(t('api.copyFailed'));
    }
  };

  return (
    <div className="page page-stack docs-page">
      <DocsNavigation />
      <div className="page-stack doc-content" id="api-intro">
        <PageHeader
          eyebrow={t('common:nav.openApi')}
          title={t('api.answerHeading')}
          description={t('api.answer')}
        />

        <section className="doc-section">
          <p className="doc-markdown">
            {t('api.intro')} {t('api.baseUrl')}
          </p>
          <CodeBlock>{`${base}/api/open/v1`}</CodeBlock>
          <ul className="doc-list">
            <li>{t('api.ruleWhitelist')}</li>
            <li>{t('api.ruleKey')}</li>
            <li>{t('api.rulePaging')}</li>
            <li>
              {t('api.listResponse')}
              <code className="inline-code">{'{ items, total, page, pageSize, totalPages }'}</code>
            </li>
          </ul>
        </section>

        <section className="doc-section">
          <h2 id="api-filters" className="section-heading">
            {t('api.filterTitle')}
          </h2>
          <p className="doc-markdown">{t('api.filterApplies')}</p>
          <DataGrid>
            <thead>
              <tr>
                <th>{t('api.colParam')}</th>
                <th>{t('api.colDesc')}</th>
              </tr>
            </thead>
            <tbody>
              {filterRows.map((row) => (
                <tr key={row.param}>
                  <td className="font-mono text-[11.5px]">{row.param}</td>
                  <td className="muted">{t(`api.${row.descKey}`)}</td>
                </tr>
              ))}
            </tbody>
          </DataGrid>
          <CodeBlock>
            {`${base}/api/open/v1/articles?yearFrom=2018&yearTo=2022&journals=${encodeURIComponent('MIS Quarterly,Information Systems Research')}`}
          </CodeBlock>
        </section>

        <section className="doc-section">
          <h2 id="api-endpoints" className="section-heading">
            {t('api.endpointsTitle')}
          </h2>
          <div className="doc-endpoint-list">
            {ENDPOINTS.map((ep) => (
              <article key={ep.id} id={'endpoint-' + ep.id} className="doc-endpoint">
                <div className="doc-endpoint-head">
                  <Status variant="success">{ep.method}</Status>
                  <code className="doc-path">{ep.path}</code>
                </div>
                <p className="doc-description">{t(`api.endpoints.${ep.endpointKey}`)}</p>
                {ep.query && (
                  <p className="muted text-[11px]">
                    {t('api.queryLabel')}
                    <code className="font-mono">{ep.query}</code>
                  </p>
                )}
                <div className="doc-command-row">
                  <CodeBlock>{ep.curl.replaceAll('$BASE', base)}</CodeBlock>
                  <Action
                    size="sm"
                    icon={<Copy />}
                    className="shrink-0"
                    onClick={() => handleCopyCurl(ep.curl)}
                    title={t('api.copyCurl')}
                    aria-label={t('api.copyCurl')}
                  />
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
