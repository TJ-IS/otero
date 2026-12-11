import Link from 'next/link';
import { notFound } from 'next/navigation';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import Markdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { CreatorLinks, PageHeading, ResourceError } from '../../../components/catalog';
import { ArticleStructure } from '../../../components/article-structure';
import { PdfButton } from '../../../components/pdf-button';
import { workbenchEnabled, workbenchURL } from '../../../lib/workbench';
import { getOpen, itemPath, openURL, queryString } from '../../../lib/api';

const itemFor = async (key) => (await getOpen(itemPath(key), {}, { optional: true }))?.item;

export async function generateMetadata({ params }) {
  const { key } = await params;
  const item = await itemFor(key).catch(() => null);
  return item
    ? { title: item.fields.title, description: item.fields.abstractNote?.slice(0, 200) }
    : { title: 'Article' };
}

export default async function Article({ params, searchParams }) {
  const { key } = await params;
  const view = (await searchParams).view;
  const fullText = view === 'fulltext';
  const structure = view === 'structure';
  const path = itemPath(key);
  const [metadata, text, extracted] = await Promise.allSettled([
    itemFor(key),
    fullText ? getOpen(`${path}/markdown`, {}, { optional: true }) : null,
    structure ? getOpen(`${path}/structure`, {}, { optional: true }) : null,
  ]);
  if (metadata.status === 'rejected')
    return (
      <>
        <PageHeading title="Article" />
        <ResourceError error={metadata.reason} />
      </>
    );
  const item = metadata.value;
  if (!item) notFound();
  const fields = item.fields;
  const doi = fields.DOI?.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  const issue = [
    fields.volume && `Volume ${fields.volume}`,
    fields.issue && `Issue ${fields.issue}`,
    fields.pages && `Pages ${fields.pages}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const imageBase = `/api/attachments/${encodeURIComponent(item.key)}/fulltext/`;
  const markdownURL = (url, attribute) => {
    if (attribute !== 'src' || /^[a-z][a-z\d+.-]*:|^\//i.test(url)) return defaultUrlTransform(url);
    return (
      imageBase +
      url
        .split('/')
        .filter((part) => part && part !== '.' && part !== '..')
        .map(encodeURIComponent)
        .join('/')
    );
  };
  return (
    <>
      <Link className="text-link back-link" href="/library">
        <ArrowLeft size={16} strokeWidth={1.65} /> Library
      </Link>
      <header className="article-header">
        <p className="article-meta">
          {fields.publicationTitle && (
            <Link href={`/library${queryString({ journal: fields.publicationTitle })}`}>
              {fields.publicationTitle}
            </Link>
          )}
          {fields.date && ` · ${fields.date}`}
        </p>
        <PageHeading title={fields.title || 'Untitled article'} />
        <p className="article-byline">
          <CreatorLinks creators={item.creators} />
        </p>
      </header>
      <div className="article-layout">
        <section className="reading-panel">
          <nav className="reading-nav" aria-label="Article sections">
            <Link href={path} aria-current={!fullText && !structure ? 'page' : undefined}>
              Abstract
            </Link>
            <Link href={`${path}?view=fulltext`} aria-current={fullText ? 'page' : undefined}>
              Full text
            </Link>
            <Link href={`${path}?view=structure`} aria-current={structure ? 'page' : undefined}>
              Outline &amp; figures
            </Link>
          </nav>
          {structure ? (
            extracted.status === 'fulfilled' ? (
              <ArticleStructure data={extracted.value} />
            ) : (
              <ResourceError error={extracted.reason} />
            )
          ) : fullText ? (
            text.status === 'rejected' ? (
              <ResourceError error={text.reason} />
            ) : text.value ? (
              <div className="reader">
                <Markdown
                  remarkPlugins={[remarkGfm, remarkMath]}
                  rehypePlugins={[rehypeKatex]}
                  urlTransform={markdownURL}
                >
                  {text.value.markdown}
                </Markdown>
              </div>
            ) : (
              <p className="empty-state">
                Full text is unavailable for this article. Check the PDF or publisher link.
              </p>
            )
          ) : (
            <p className="abstract">
              {fields.abstractNote || 'No abstract is available for this article.'}
            </p>
          )}
        </section>
        <aside className="article-tools">
          <Typography variant="h3" component="h2">
            Article access
          </Typography>
          <PdfButton endpoint={openURL(`${path}/pdf-url`)} />
          {workbenchEnabled() && (
            <Button href={workbenchURL(path)} variant="outlined">
              Reader &amp; chat
            </Button>
          )}
          {doi && (
            <a
              className="text-link doi-link"
              href={`https://doi.org/${doi.split('/').map(encodeURIComponent).join('/')}`}
            >
              {doi} <ArrowUpRight size={15} strokeWidth={1.65} />
            </a>
          )}
          {issue && <p>{issue}</p>}
          <div className="citation-links">
            <Typography variant="h3" component="h2">
              Export citation
            </Typography>
            <a download={`${key}.bib`} href={openURL(`${path}/export`, { format: 'bibtex' })}>
              BibTeX
            </a>
            <a download={`${key}.ris`} href={openURL(`${path}/export`, { format: 'ris' })}>
              RIS
            </a>
          </div>
        </aside>
      </div>
    </>
  );
}
