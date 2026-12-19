import { memo, useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { Action } from '@/components/glass/actions';
import { Progress } from '@/components/glass/data';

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
  const { data, format, loading, error, refresh, renderer } = fulltext;
  // Resolve the parser before mounting the article so a late import cannot
  // cause a second parse. Keep rendering long documents interruptible.
  const modules = useDeferredValue(renderer.data);
  if (format === 'markdown' && modules && modules === renderer.data) {
    const { FulltextMarkdown, MathMarkdown } = modules;
    return (
      <FulltextMarkdown
        MathMarkdown={MathMarkdown}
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
    return <Progress label={t(fulltext.withMath ? 'page.loadingMath' : 'fulltext.loadingMd')} />;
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
  return (
    <p className="article-text-status" role="status">
      {t('fulltext.unavailable')}
    </p>
  );
}
