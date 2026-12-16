import { memo, useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { useAsync } from '@/hooks/useAsync';
import { Action } from './glass/actions';
import { Progress } from './glass/data';

function splitLongLine(line) {
  if (line.length < 1000) return [line];
  const paragraphs = [];
  let start = 0;
  for (const match of line.matchAll(/[.!?][”"’)]*(?=\s+[A-Z“"(])|[。！？][”’」』]*/gu)) {
    const end = match.index + match[0].length;
    if (end - start < 650 || line.length - end < 180) continue;
    paragraphs.push(line.slice(start, end));
    start = end;
  }
  paragraphs.push(line.slice(start));
  return paragraphs;
}

const PlainText = memo(function PlainText({ text }) {
  return (
    <article className="fulltext-prose plain-text">
      {text
        .split(/\r\n?|\n/)
        .flatMap(splitLongLine)
        .map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
    </article>
  );
});

export function ArticleBody({ fulltext, contentRef, references, onCiteJump }) {
  const { t } = useTranslation(['item', 'common']);
  const { data, format, loading, error, refresh, state, active } = fulltext;
  // Resolve the module before mounting the parser. A Suspense retry during
  // figure loading can otherwise parse the same long article twice.
  const renderer = useAsync(
    () => import('./FulltextMarkdown').then((module) => module.FulltextMarkdown),
    [],
    { enabled: format === 'markdown' },
  );
  // Let React yield between parsing the document and mounting its nodes.
  const FulltextMarkdown = useDeferredValue(renderer.data);
  if (format === 'markdown' && FulltextMarkdown) {
    return (
      <FulltextMarkdown
        contentRef={contentRef}
        markdown={data.markdown}
        imagesBaseUrl={data.imagesBaseUrl}
        resourceScope={fulltext.scope}
        references={references}
        onCiteJump={onCiteJump}
      />
    );
  }
  if (format === 'plainText') return <PlainText text={data.plainText} />;
  if ((format === 'markdown' && !renderer.error) || (loading && !data)) {
    return <Progress label={t('fulltext.loadingMd')} />;
  }
  if (error || renderer.error) {
    return (
      <div className="article-text-status" role="alert">
        {t('fulltext.loadFailed')}
        <Action size="sm" onClick={renderer.error ? renderer.refresh : refresh} disabled={loading}>
          {t('common:retry')}
        </Action>
      </div>
    );
  }
  if (active) {
    return (
      <Progress
        variant="message"
        label={`${t(`fulltextStatus.${state}`)}… ${t('fulltext.autoRefreshShort')}`}
      />
    );
  }
  return (
    <p className="article-text-status" role="status">
      {t(state === 'failed' ? 'fulltext.parseFailed' : 'fulltext.unavailable')}
    </p>
  );
}
