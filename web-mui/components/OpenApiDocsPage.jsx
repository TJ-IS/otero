'use client';
import { InlineAction } from '@/components/glass/toolbar';
import { useScope } from './scope-provider';
import { workspaceScroller } from './browse-history';
import { useAsync } from '@/hooks/useAsync';
import { DataGrid, Status, TintLayer } from '@/components/glass/data';
import { toast } from '@ui-sdk/core/toast';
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
    query: 'view',
  },
  {
    id: 'journals',
    endpointKey: 'journals',
    method: 'GET',
    path: '/api/open/v1/journals',
  },
  {
    id: 'missing-pdf-dois',
    endpointKey: 'missingPdfDois',
    method: 'GET',
    path: '/api/open/v1/journals/missing-pdf-dois',
    query: 'journal',
  },
  {
    id: 'articles',
    endpointKey: 'articles',
    method: 'GET',
    path: '/api/open/v1/articles',
    query:
      'q, searchIn, match, view, page, pageSize, journal|journals, year, yearFrom, yearTo, type, resources, hasPdf, hasFullText, yearStatus',
  },
  {
    id: 'articles-export',
    endpointKey: 'exportArticles',
    method: 'GET',
    path: '/api/open/v1/articles/export',
    query:
      'format=bibtex|ris, q, searchIn, match, journal|journals, year, yearFrom, yearTo, type, hasPdf, hasFullText, yearStatus',
  },
  {
    id: 'facets',
    endpointKey: 'facets',
    method: 'GET',
    path: '/api/open/v1/facets',
    query:
      'q, searchIn, match, journal|journals, year, yearFrom, yearTo, type, hasPdf, hasFullText, yearStatus',
  },
  {
    id: 'authors',
    endpointKey: 'authors',
    method: 'GET',
    path: '/api/open/v1/authors',
    query: 'q (required), page, pageSize, journal|journals, year, yearFrom, yearTo, type',
  },
  {
    id: 'author-items',
    endpointKey: 'authorItems',
    method: 'GET',
    path: '/api/open/v1/authors/:id/items',
    query: 'page, pageSize, journal|journals, year, yearFrom, yearTo, type, view, resources',
  },
  {
    id: 'search',
    endpointKey: 'search',
    method: 'GET',
    path: '/api/open/v1/search',
    query:
      'q (required), view, resources, page, pageSize, journal|journals, year, yearFrom, yearTo, type',
  },
  {
    id: 'by-doi',
    endpointKey: 'doiItem',
    method: 'GET',
    path: '/api/open/v1/items/by-doi',
    query: 'doi, resources',
  },
  {
    id: 'by-doi-md',
    endpointKey: 'doiMarkdown',
    method: 'GET',
    path: '/api/open/v1/items/by-doi/markdown',
    query: 'doi',
  },
  {
    id: 'by-doi-pdf',
    endpointKey: 'doiPdf',
    method: 'GET',
    path: '/api/open/v1/items/by-doi/pdf-url',
    query: 'doi',
  },
  {
    id: 'by-key',
    endpointKey: 'item',
    method: 'GET',
    path: '/api/open/v1/items/:key',
  },
  {
    id: 'by-key-md',
    endpointKey: 'itemMarkdown',
    method: 'GET',
    path: '/api/open/v1/items/:key/markdown',
  },
  {
    id: 'by-key-pdf',
    endpointKey: 'itemPdf',
    method: 'GET',
    path: '/api/open/v1/items/:key/pdf-url',
  },
  {
    id: 'by-key-structure',
    endpointKey: 'itemStructure',
    method: 'GET',
    path: '/api/open/v1/items/:key/structure',
    query: 'parts',
  },
  {
    id: 'by-key-export',
    endpointKey: 'itemExport',
    method: 'GET',
    path: '/api/open/v1/items/:key/export',
    query: 'format=bibtex|ris',
  },
  {
    id: 'stats-overview',
    endpointKey: 'statsOverview',
    method: 'GET',
    path: '/api/open/v1/stats/overview',
  },
  {
    id: 'stats-timeline',
    endpointKey: 'statsTimeline',
    method: 'GET',
    path: '/api/open/v1/stats/timeline',
    query:
      'q, searchIn, match, journal|journals, year, yearFrom, yearTo, type, hasPdf, hasFullText, yearStatus',
  },
  {
    id: 'skill',
    endpointKey: 'skill',
    method: 'GET',
    path: '/api/open/v1/SKILL.md',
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
    const links = Array.from(nav.current.querySelectorAll('a'));
    const sections = links
      .map((link) => document.getElementById(link.hash.slice(1)))
      .filter(Boolean);
    if (!sections.length) return;
    const body = nav.current.closest('.workspace-body');
    let scroller, margin, offsets;
    let frame = 0;
    function update() {
      frame = 0;
      const current = scroller.scrollTop + margin + 4;
      const bottom =
        scroller.scrollTop > 0 &&
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      const index = bottom
        ? sections.length - 1
        : Math.max(
            0,
            offsets.findLastIndex((offset) => offset <= current),
          );
      setActive(sections[index].id);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    function measure() {
      scroller = workspaceScroller();
      margin = parseFloat(getComputedStyle(sections[0]).scrollMarginTop) || 0;
      const top = scroller.scrollTop;
      offsets = sections.map((section) => section.getBoundingClientRect().top + top);
      schedule();
    }
    const observer = new ResizeObserver(measure);
    observer.observe(document.getElementById('api-intro'));
    measure();
    function jump() {
      const target = sections.find((section) => `#${section.id}` === location.hash);
      if (target) {
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'start' });
        schedule();
      }
    }
    jump();
    body.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('hashchange', jump);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      body.removeEventListener('scroll', schedule);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('hashchange', jump);
      window.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    const box = nav.current;
    const link = box.querySelector('[aria-current]');
    if (!link) return;
    const rect = link.getBoundingClientRect(),
      root = box.getBoundingClientRect();
    if (rect.bottom > root.bottom || rect.top < root.top)
      box.scrollTop += rect.top - root.top - box.clientHeight / 2;
    if (rect.right > root.right || rect.left < root.left)
      box.scrollLeft += rect.left - root.left - box.clientWidth / 2;
  }, [active]);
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

const exampleCache = new Map();

async function examples(scope, version, parentSignal) {
  const cached = exampleCache.get(scope);
  if (cached?.version === version && cached?.expires > Date.now()) return cached.value;
  const signal = AbortSignal.any([parentSignal, AbortSignal.timeout(12000)]);
  async function sample(filters) {
    const params = new URLSearchParams({
      scope,
      resources: '1',
      view: 'compact',
      pageSize: '5',
      ...filters,
    });
    const response = await fetch(`/api/open/v1/articles?${params}`, { signal });
    if (!response.ok) throw new Error(String(response.status));
    return (await response.json()).items.map(({ key, fields, resources, creators }) => ({
      key,
      fields: { DOI: fields?.DOI },
      resources,
      creators,
    }));
  }
  const parsed = await sample({ hasFullText: '1' });
  const items = [...parsed];
  // Check the public endpoint itself. A completed extraction can be plain text only.
  async function available(rows, suffix) {
    for (const item of rows.slice(0, 3)) {
      const key = encodeURIComponent(item.key);
      const params = new URLSearchParams({ scope });
      if (suffix === 'structure') params.set('parts', 'outline');
      const response = await fetch(`/api/open/v1/items/${key}/${suffix}?${params}`, {
        signal,
        cache: 'no-store',
      });
      if (response.ok && suffix === 'structure') {
        const { state, outline } = await response.json();
        if (state === 'done' && outline?.length) return item;
        continue;
      }
      await response.body?.cancel();
      if (response.ok) return item;
      if (response.status !== 404) throw new Error(String(response.status));
    }
  }
  async function findPdf() {
    const candidate = await available(
      parsed.filter((item) => item.resources?.pdf),
      'pdf-url',
    );
    if (candidate) return candidate;
    const others = (await sample({ hasPdf: '1' })).filter(
      (item) => !parsed.some((row) => row.key === item.key),
    );
    items.push(...others);
    return available(
      others.filter((item) => item.resources?.pdf),
      'pdf-url',
    );
  }
  const candidates = parsed.filter((item) => item.resources?.fullText && item.fields.DOI);
  const results = await Promise.allSettled([
    available(candidates, 'markdown'),
    findPdf(),
    available(candidates, 'structure'),
  ]);
  if (!items.length) items.push(...(await sample({})));
  const article = items.find((row) => row.fields.DOI) || items[0];
  const author = items
    .flatMap((row) => row.creators || [])
    .find((a) => a.id && a.lastName && a.creatorType === 'author');
  const [markdown, pdf, structure] = results.map((result) => result.value);
  const incomplete = results.some((result) => result.status === 'rejected');
  const value = { article, author, markdown, pdf, structure, incomplete };
  if (!incomplete && !signal.aborted) {
    exampleCache.set(scope, { version, value, expires: Date.now() + 300000 });
  }
  return value;
}

function exampleCommand(endpoint, base, scope, journal, samples) {
  const { article, author, markdown, pdf, structure } = samples || {};
  const id = endpoint.id;
  const item = id.endsWith('-pdf')
    ? pdf
    : id.endsWith('-md')
      ? markdown
      : id === 'by-key-structure'
        ? structure
        : article;
  const path = endpoint.path
    .replace(':key', encodeURIComponent(item?.key || 'ITEM_KEY'))
    .replace(':id', String(author?.id || 'AUTHOR_ID'));
  const params = new URLSearchParams();
  if (!['scopes', 'skill'].includes(id)) params.set('scope', scope);
  if (['scopes', 'articles', 'search', 'author-items'].includes(id)) params.set('view', 'compact');
  if (['articles', 'search', 'author-items'].includes(id)) params.set('resources', '1');
  if (id === 'by-key-structure') params.set('parts', 'outline');
  if (id === 'articles') {
    params.set('q', 'digital transformation');
    params.set('searchIn', 'titleAbstract');
    params.set('match', 'phrase');
    params.set('pageSize', '10');
  }
  if (id === 'articles-export') {
    params.set('format', 'bibtex');
    params.set('q', article?.fields?.DOI || 'DOI_VALUE');
  }
  if (id === 'by-key-export') params.set('format', 'ris');
  if (id.startsWith('by-doi')) params.set('doi', item?.fields?.DOI || 'DOI_VALUE');
  if (['search', 'authors'].includes(id)) params.set('q', author?.lastName || 'AUTHOR_NAME');
  if (['facets', 'stats-timeline', 'missing-pdf-dois'].includes(id) && journal)
    params.set('journal', journal);
  if (id === 'by-key' || id === 'by-doi') params.set('resources', '1');
  const url = `${base}${path}${params.size ? `?${params}` : ''}`;
  return {
    text: `curl ${id === 'articles-export' ? '-OJ ' : ''}"${url}"`,
    template: /ITEM_KEY|AUTHOR_ID|AUTHOR_NAME|DOI_VALUE/.test(url),
  };
}

export function OpenApiDocsPage() {
  const { t } = useTranslation(['docs', 'common']);
  const [base, setBase] = useState('');
  const { scope, journals } = useScope();
  const code = scope.code === 'maintenance' ? 'all' : scope.code;
  const samples = useAsync(
    (signal) => examples(code, scope.version, signal),
    [code, scope.version],
  );
  const journal = samples.data?.article?.resources?.journal || journals[0]?.name;
  const commands = ENDPOINTS.map((ep) => ({
    ...ep,
    ...exampleCommand(ep, base, code, journal, samples.data),
  }));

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
      { param: 'searchIn / match', descKey: 'filterSearchIn' },
      { param: 'view', descKey: 'filterView' },
      { param: 'parts', descKey: 'filterParts' },
      { param: 'resources', descKey: 'filterResources' },
      { param: 'hasPdf / hasFullText / yearStatus', descKey: 'filterAvailability' },
      { param: 'journal', descKey: 'filterJournal' },
      { param: 'journals', descKey: 'filterJournals' },
      { param: 'year', descKey: 'filterYear' },
      { param: 'yearFrom / yearTo', descKey: 'filterYearRange' },
      { param: 'type', descKey: 'filterType' },
    ],
    [],
  );

  const handleCopyCurl = async (curl) => {
    const text = curl;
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
      <div className="page-stack doc-content" id="api-intro" tabIndex={-1}>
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
          <h2 tabIndex={-1} id="api-filters" className="section-heading">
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
            {`${base}/api/open/v1/articles?${new URLSearchParams({
              scope: code,
              q: 'digital transformation',
              searchIn: 'titleAbstract',
              match: 'phrase',
              view: 'compact',
              resources: '1',
              journals: journals
                .slice(0, 2)
                .map((j) => j.name)
                .join(','),
            })}`}
          </CodeBlock>
        </section>

        <section className="doc-section">
          <h2 tabIndex={-1} id="api-endpoints" className="section-heading">
            {t('api.endpointsTitle')}
          </h2>
          {(samples.error || samples.data?.incomplete) && (
            <InlineAction onClick={samples.refresh}>{t('common:retry')}</InlineAction>
          )}
          <div className="doc-endpoint-list">
            {commands.map((ep) => (
              <article tabIndex={-1} key={ep.id} id={'endpoint-' + ep.id} className="doc-endpoint">
                <div className="doc-endpoint-head">
                  <Status variant="success">{ep.method}</Status>
                  <code className="doc-path">{ep.path}</code>
                </div>
                <p className="doc-description">{t(`api.endpoints.${ep.endpointKey}`)}</p>
                {ep.id !== 'skill' && (
                  <p className="muted text-[11px]">
                    {t('api.queryLabel')}
                    <code className="font-mono">
                      {[
                        ep.id === 'scopes' ? '' : 'scope',
                        ep.query || (['by-doi', 'by-key'].includes(ep.id) ? 'resources' : ''),
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </code>
                  </p>
                )}
                {ep.template && !samples.loading && (
                  <p className="group-summary">{t('api.replaceExample')}</p>
                )}
                <div className="doc-command-row">
                  <CodeBlock>{ep.text}</CodeBlock>
                  <InlineAction
                    className="doc-copy"
                    disabled={!base || (ep.template && samples.loading)}
                    onClick={() => handleCopyCurl(ep.text)}
                    title={t('api.copyCurl')}
                    aria-label={`${t('api.copyCurl')} ${ep.path}`}
                  >
                    <Copy size={16} />
                  </InlineAction>
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
