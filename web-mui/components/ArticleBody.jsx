import { lazy, memo, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Action } from './glass/actions';
import { Progress } from './glass/data';

const FulltextMarkdown = lazy(() =>
  import('./FulltextMarkdown').then((module) => ({ default: module.FulltextMarkdown })),
);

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
  if (format === 'markdown') {
    return (
      <Suspense fallback={<Progress label={t('fulltext.loadingMd')} />}>
        <FulltextMarkdown
          contentRef={contentRef}
          markdown={data.markdown}
          imagesBaseUrl={data.imagesBaseUrl}
          resourceScope={fulltext.scope}
          references={references}
          onCiteJump={onCiteJump}
        />
      </Suspense>
    );
  }
  if (format === 'plainText') return <PlainText text={data.plainText} />;
  if (loading && !data) return <Progress label={t('fulltext.loadingMd')} />;
  if (error) {
    return (
      <div className="article-text-status" role="alert">
        {t('fulltext.loadFailed')}
        <Action size="sm" onClick={refresh} disabled={loading}>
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
