import { InlineAction } from '@/components/glass/toolbar';
import { Progress } from '@/components/glass/data';
import { ArticleImage, ImageLightbox } from './ArticleImage';
import { createContext, lazy, memo, Suspense, useContext, useMemo, useState } from 'react';
import { useScope } from '@/components/scope-provider';
import { useTranslation } from 'react-i18next';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import DOMPurify from 'dompurify';
import { headingId } from '@/features/reader/fulltext';
import {
  buildReferenceIndex,
  rehypeCitations,
  tokenizeCitations,
} from '@/features/reader/citations';
import { CitationRef } from './CitationRef';

// KaTeX CSS — imported once for this view. Vite bundles it.
import 'katex/dist/katex.min.css';

const MathMarkdown = lazy(() =>
  import('./MathMarkdown').then((module) => ({ default: module.MathMarkdown })),
);

const CitationContext = createContext(null);

function CitationText({ children }) {
  const { index, byId, onCiteJump } = useContext(CitationContext);
  if (!index.size || typeof children !== 'string') return children;
  return tokenizeCitations(children, index).map((part, position) => {
    if (part.type === 'text') return part.value;
    return (
      <CitationRef
        key={position}
        refs={part.refIds.map((id) => byId.get(id))}
        onNavigate={onCiteJump}
      >
        {part.value}
      </CitationRef>
    );
  });
}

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

// A late reference index, a new ref callback or opening the lightbox must
// not send the entire article back through remark, rehype and KaTeX.
const MarkdownContent = memo(function MarkdownContent({ markdown, components, withCitations }) {
  const plugins = withCitations ? [rehypeCitations] : [];
  if (containsMath(markdown)) {
    return (
      <MathMarkdown markdown={markdown} components={components} extraRehypePlugins={plugins} />
    );
  }
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeRaw, ...plugins]}
      components={components}
    >
      {markdown}
    </ReactMarkdown>
  );
});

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
  const citations = useMemo(
    () => ({
      index: buildReferenceIndex(references),
      byId: new Map((references || []).map((r) => [r.id, r])),
      onCiteJump,
    }),
    [references, onCiteJump],
  );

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
      'otero-citation-text': CitationText,
      a: ({ href, children, node: _node, ...rest }) => (
        <a href={href} target="_blank" rel="noreferrer" {...rest}>
          {children}
        </a>
      ),
      table: ({ children, ...rest }) => (
        <div className="markdown-table">
          <table {...rest}>{children}</table>
        </div>
      ),
    }),
    [imagesBaseUrl, scope.code, resourceScope],
  );

  return (
    <>
      <Suspense fallback={<Progress label={t('page.loadingMath')} />}>
        <article
          ref={contentRef}
          className={`fulltext-prose min-w-0 max-w-full overflow-x-hidden ${className}`.trim()}
        >
          <CitationContext.Provider value={citations}>
            <MarkdownContent
              markdown={safeMarkdown}
              components={mdComponents}
              withCitations={references != null}
            />
          </CitationContext.Provider>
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
