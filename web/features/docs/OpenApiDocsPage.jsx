import { InlineAction } from '@/components/glass/toolbar';
import { useScope } from '@/components/scope-provider';
import { useAsync } from '@/hooks/useAsync';
import { DataGrid, Status } from '@/components/glass/data';
import { toast } from '@ui-sdk/core/toast';
import { copyText } from '@/lib/clipboard';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy } from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePageMeta } from '@/hooks/usePageMeta';
import { webApiJsonLd } from '@/lib/seo';
import { PageHeader } from '@/components/PageHeader';
import { ENDPOINTS } from './endpoints';
import { examples, exampleCommand } from './examples';
import { DocsNavigation } from './DocsNavigation';

function CodeBlock({ children, className }) {
  return <pre className={cn('code', className)}>{children}</pre>;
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
