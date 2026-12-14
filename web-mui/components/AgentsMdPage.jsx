import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { GlassTabs } from './liquid-glass/glass-tabs';
import { Action } from '@/components/glass/actions';
import { Progress, EmptyState } from '@/components/glass/data';
import { toast } from '@/components/liquid-glass/glass-toast';
import { copyText } from '@/lib/clipboard';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePageMeta } from '@/hooks/usePageMeta';
import { PageHeader } from '@/components/PageHeader';

function CodeBlock({ children, className }) {
  return <pre className={cn('code', className)}>{children}</pre>;
}

function currentOrigin() {
  if (typeof window === 'undefined') return '';
  return window.location.origin;
}

export function AgentsMdPage() {
  const { t } = useTranslation(['docs', 'common']);
  const [view, setView] = useState('preview');
  const [agentsMd, setAgentsMd] = useState('');
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [copiedCommand, setCopiedCommand] = useState(false);
  const [origin, setOrigin] = useState('');

  usePageMeta({
    title: t('common:seo.docsAgentsTitle'),
    description: t('common:seo.docsAgentsDescription'),
    canonicalPath: '/docs/agents',
  });

  useEffect(() => {
    setOrigin(currentOrigin());
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch('/api/open/v1/SKILL.md')
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then((text) => {
        if (!cancelled) setAgentsMd(text);
      })
      .catch((err) => {
        if (!cancelled) {
          setAgentsMd('');
          toast.error(t('agents.loadFailed', { message: err.message }));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

  const installCommand = origin
    ? `npx skills add ${origin}`
    : 'npx skills add https://ais-basket.xyz';

  const handleCopy = async () => {
    if (!agentsMd) return;
    try {
      await copyText(agentsMd);
      setCopied(true);
      toast.success(t('agents.copiedMd'));
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t('agents.copyFailed'));
    }
  };

  const handleCopyCommand = async () => {
    try {
      await copyText(installCommand);
      setCopiedCommand(true);
      toast.success(t('agents.copiedCommand'));
      setTimeout(() => setCopiedCommand(false), 2000);
    } catch {
      toast.error(t('agents.copyFailed'));
    }
  };

  return (
    <div className="page page-stack">
      <PageHeader
        eyebrow={t('common:nav.openApi')}
        title={t('agents.answerHeading')}
        description={t('agents.answer')}
      />
      <section className="doc-section">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold tracking-tight">{t('agents.installHeading')}</h3>
          <Action size="sm" onClick={handleCopyCommand}>
            {copiedCommand ? <Check className="size-4" /> : <Copy className="size-4" />}
            {copiedCommand ? t('agents.copied') : t('agents.copyCommand')}
          </Action>
        </div>
        <CodeBlock>{installCommand}</CodeBlock>
      </section>
      <section className="doc-section">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold tracking-tight">{t('agents.previewHeading')}</h3>
            <p className="doc-markdown">{t('agents.hint')}</p>
          </div>
          <div className="flex items-center gap-1.5">
            <Action size="sm" onClick={handleCopy} disabled={!agentsMd || loading}>
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied ? t('agents.copied') : t('agents.copy')}
            </Action>
            <Action size="sm" asChild>
              <a href="/api/open/v1/SKILL.md" target="_blank" rel="noreferrer">
                <ExternalLink className="size-4" />
                {t('agents.rawFile')}
              </a>
            </Action>
          </div>
        </div>

        <GlassTabs
          size="sm"
          aria-label="SKILL.md"
          value={view}
          onValueChange={setView}
          options={[
            { value: 'preview', label: t('common:preview') },
            { value: 'source', label: t('common:source') },
          ]}
        />
        {loading ? (
          <Progress variant="message" label={t('agents.loading')} />
        ) : !agentsMd ? (
          <EmptyState title={t('agents.empty')} />
        ) : view === 'preview' ? (
          <article className="skill-text fulltext-prose">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              skipHtml
              disallowedElements={['img', 'input']}
              components={{
                h1: ({ children }) => <h2>{children}</h2>,
                table: ({ children }) => (
                  <div className="data-scroll">
                    <table>{children}</table>
                  </div>
                ),
              }}
            >
              {agentsMd.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')}
            </ReactMarkdown>
          </article>
        ) : (
          <CodeBlock className="max-h-[calc(100dvh-12rem)] overflow-y-auto">{agentsMd}</CodeBlock>
        )}
      </section>
    </div>
  );
}
