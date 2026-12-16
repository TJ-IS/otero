import { InlineAction } from '@/components/glass/toolbar';
import { Progress } from '@/components/glass/data';
import { ArticleImage, ImageLightbox } from './ArticleImage';
import { lazy, memo, Suspense, useMemo, useState } from 'react';
import { useScope } from './scope-provider';
import { useTranslation } from 'react-i18next';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import DOMPurify from 'dompurify';
import { headingId } from '@/lib/fulltext';
import { buildReferenceIndex, rehypeCitations } from '@/lib/citations';
import { CitationRef } from './CitationRef';

// KaTeX CSS — imported once for this view. Next.js bundles it.
import 'katex/dist/katex.min.css';

const MathMarkdown = lazy(() =>
  import('./MathMarkdown').then((module) => ({ default: module.MathMarkdown })),
);

function containsMath(markdown) {
  return /\$\$|\$[^$\n]+\$|\\\(|\\\[/.test(markdown);
}

function MarkdownHeading({ node, children, ...props }) {
  const Heading = node.tagName;
  return (
    <Heading id={headingId(children)} {...props}>
      {children}
    </Heading>
  );
}

export const FulltextMarkdown = memo(function FulltextMarkdown({
  markdown,
  imagesBaseUrl,
  resourceScope,
  className = '',
  references,
  onCiteJump,
  contentRef,
}) {
  const { t } = useTranslation('item');
  const { scope } = useScope();
  const [lightbox, setLightbox] = useState({ open: false, src: '', alt: '' });

  // MinerU output is imported content. Keep supported HTML (notably tables)
  // while removing executable markup before rehypeRaw turns it into React nodes.
  const safeMarkdown = useMemo(
    () =>
      DOMPurify.sanitize(markdown || '', {
        USE_PROFILES: { html: true },
        FORBID_TAGS: ['style', 'iframe', 'object', 'embed', 'form', 'input', 'button'],
        FORBID_ATTR: ['style'],
      }),
    [markdown],
  );
  const hasMath = useMemo(() => containsMath(safeMarkdown), [safeMarkdown]);
  const refIndex = useMemo(() => buildReferenceIndex(references), [references]);
  const refById = useMemo(() => new Map((references || []).map((r) => [r.id, r])), [references]);
  const extraRehypePlugins = useMemo(() => [[rehypeCitations, refIndex]], [refIndex]);

  const mdComponents = useMemo(
    () => ({
      h1: MarkdownHeading,
      h2: MarkdownHeading,
      h3: MarkdownHeading,
      h4: MarkdownHeading,
      h5: MarkdownHeading,
      h6: MarkdownHeading,
      img: ({ src, alt }) => {
        const source =
          src?.startsWith('http') || src?.startsWith('/')
            ? src
            : `${imagesBaseUrl || ''}/${String(src).replace(/^\.\//, '')}`;
        let fullSrc = source;
        if (source?.startsWith('/api/attachments/')) {
          const url = new URL(source, 'https://otero.local');
          url.searchParams.set('scope', resourceScope || scope.code);
          fullSrc = url.pathname + url.search + url.hash;
        }
        return (
          <span className="markdown-image">
            <InlineAction
              className="markdown-image-button"
              onClick={() => setLightbox({ open: true, src: fullSrc, alt: alt || '' })}
            >
              <ArticleImage src={fullSrc} alt={alt} />
            </InlineAction>
            {alt && <span className="markdown-image-caption">{alt}</span>}
          </span>
        );
      },
      a: ({ href, children, node: _node, className: linkClass, ...rest }) => {
        const refIds = rest['data-ref-ids'];
        if (refIds) {
          const refs = String(refIds)
            .split(',')
            .map((id) => refById.get(id))
            .filter(Boolean);
          if (refs.length) {
            return (
              <CitationRef refs={refs} onNavigate={onCiteJump}>
                {children}
              </CitationRef>
            );
          }
        }
        return (
          <a href={href} target="_blank" rel="noreferrer" className={linkClass} {...rest}>
            {children}
          </a>
        );
      },
      table: ({ children, ...rest }) => (
        <div className="markdown-table">
          <table {...rest}>{children}</table>
        </div>
      ),
    }),
    [imagesBaseUrl, onCiteJump, refById, scope.code, resourceScope],
  );

  return (
    <>
      <Suspense fallback={<Progress label={t('page.loadingMath')} />}>
        <article
          ref={contentRef}
          className={`fulltext-prose min-w-0 max-w-full overflow-x-hidden ${className}`.trim()}
        >
          {hasMath ? (
            <MathMarkdown
              markdown={safeMarkdown}
              components={mdComponents}
              extraRehypePlugins={extraRehypePlugins}
            />
          ) : (
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeRaw, ...extraRehypePlugins]}
              components={mdComponents}
            >
              {safeMarkdown}
            </ReactMarkdown>
          )}
        </article>
      </Suspense>
      <ImageLightbox
        src={lightbox.src}
        alt={lightbox.alt}
        open={lightbox.open}
        onOpenChange={(open) => setLightbox((s) => ({ ...s, open }))}
      />
    </>
  );
});
