'use client';

import { memo } from 'react';
import { Link } from '@/lib/router';
import { itemTitle, yearOf } from '@/lib/items';
import { highlight, snippetAround } from '@/lib/highlight';
import { AuthorLinks } from './AuthorLinks';
import { RecordRow } from './glass/data';
import { GlassButtonGroupItem } from './liquid-glass/glass-button-group';

export const ArticleRow = memo(function ArticleRow({
  item,
  selected,
  query,
  onSelect,
  showSnippet,
}) {
  const { fields = {}, creators } = item;
  const title = itemTitle(item);
  const journal = fields.publicationTitle || fields.proceedingsTitle;
  const year = yearOf(fields.date);
  const snippet =
    showSnippet &&
    ((item.fulltextHit && item.fulltextSnippet) || snippetAround(fields.abstractNote, query));
  return (
    <RecordRow
      className={showSnippet ? 'search-row' : undefined}
      itemKey={item.key}
      selected={selected}
    >
      <div className="list-copy">
        {onSelect ? (
          <GlassButtonGroupItem
            data-inline-action=""
            className="record-title"
            aria-pressed={selected}
            title={title}
            onClick={() => onSelect(item.key)}
          >
            <span>{highlight(title, query)}</span>
          </GlassButtonGroupItem>
        ) : (
          <Link prefetch={false} className="record-title" to={`/items/${item.key}`}>
            {title}
          </Link>
        )}
        {creators?.length > 0 && (
          <span className="list-detail">
            <AuthorLinks creators={creators} query={query} />
          </span>
        )}
        {(journal || year) && (
          <span className="record-source">
            {journal && <span>{highlight(journal, query)}</span>}
            {year && <time>{year}</time>}
          </span>
        )}
        {snippet && <p className="search-snippet">{highlight(snippet, query)}</p>}
      </div>
    </RecordRow>
  );
});
