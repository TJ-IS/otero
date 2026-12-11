import Link from 'next/link';
import { ArrowRight, Search } from 'lucide-react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import InputAdornment from '@mui/material/InputAdornment';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { ApiError, itemPath, queryString } from '../lib/api';
import { JOURNAL_META } from '../../src/services/journalMeta.js';

const integer = new Intl.NumberFormat('en');
export const formatNumber = (value) => (value == null ? '—' : integer.format(value));

export function SearchForm({ q = '', action = '/search', label = 'Search articles or authors' }) {
  return (
    <form action={action} className="search-form" role="search">
      <TextField
        fullWidth
        name="q"
        label={label}
        defaultValue={q}
        required
        size="small"
        type="search"
        slotProps={{
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <Search size={18} strokeWidth={1.65} />
              </InputAdornment>
            ),
          },
        }}
      />
      <Button
        variant="contained"
        type="submit"
        endIcon={<ArrowRight size={17} strokeWidth={1.65} />}
      >
        Search
      </Button>
    </form>
  );
}

export function PageHeading({ title, description }) {
  return (
    <div className="page-heading">
      <Typography variant="h1" component="h1">
        {title}
      </Typography>
      {description && <p>{description}</p>}
    </div>
  );
}

export function ResourceError({ error }) {
  return (
    <Alert severity={error instanceof ApiError && error.status === 400 ? 'warning' : 'error'}>
      {error instanceof ApiError && error.status === 400
        ? error.message
        : 'The library is temporarily unavailable. Please try again.'}
    </Alert>
  );
}

export function CreatorLinks({ creators = [] }) {
  const authors = creators.filter(({ creatorType }) => creatorType === 'author');
  return authors.map((creator, index) => {
    const { id, firstName, lastName, fieldMode } = creator;
    const name = fieldMode === 1 ? lastName : [firstName, lastName].filter(Boolean).join(' ');
    return (
      <span key={`${id}-${index}`}>
        {index > 0 && ', '}
        <Link href={`/authors/${id}`}>{name}</Link>
      </span>
    );
  });
}

export function ArticleList({ items, empty = 'No articles match these filters.' }) {
  if (!items.length) return <p className="empty-state">{empty}</p>;
  return (
    <div className="article-list">
      {items.map(({ key, fields, creators, fulltextHit, fulltextSnippet }) => (
        <article key={key} className="article-row">
          <p className="article-meta">
            {[fields.publicationTitle, (fields.date || '').match(/\b\d{4}\b/)?.[0]]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <h3>
            <Link href={itemPath(key)}>{fields.title || 'Untitled article'}</Link>
          </h3>
          <p className="byline">
            <CreatorLinks creators={creators} />
          </p>
          {fulltextHit && fulltextSnippet && <p className="excerpt">{fulltextSnippet}</p>}
        </article>
      ))}
    </div>
  );
}

export function PageLinks({ page, totalPages, path, filters = {} }) {
  if (totalPages < 2 && page < 2) return null;
  const href = (number) =>
    `${path}${queryString({ ...filters, page: number === 1 ? '' : number })}`;
  return (
    <nav aria-label="Results pages" className="pagination">
      <Button variant="outlined" href={page > 1 ? href(page - 1) : undefined} disabled={page <= 1}>
        Previous
      </Button>
      <span>
        Page {formatNumber(page)}
        {totalPages > 0 && ` of ${formatNumber(totalPages)}`}
      </span>
      <Button
        variant="outlined"
        href={page < totalPages ? href(page + 1) : undefined}
        disabled={page >= totalPages}
      >
        Next
      </Button>
    </nav>
  );
}

export function JournalList({ journals, featured = false }) {
  const counts = new Map(journals?.map(({ name, itemCount }) => [name, itemCount]));
  return (
    <ul className={`journal-list${featured ? ' journal-list-featured' : ''}`}>
      {JOURNAL_META.map(({ name, abbr, publisher, homepage }) => (
        <li key={name}>
          <Link className="journal-link" href={`/library${queryString({ journal: name })}`}>
            <span className="journal-abbr">{abbr}</span>
            <span>
              <strong>{name}</strong>
              {!featured && <small>{publisher}</small>}
            </span>
            {!featured && <span className="journal-count">{formatNumber(counts.get(name))}</span>}
            <ArrowRight size={16} strokeWidth={1.65} aria-hidden="true" />
          </Link>
          {!featured && (
            <a className="publisher-link" href={homepage}>
              Journal site <span className="visually-hidden">for {name}</span>
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
