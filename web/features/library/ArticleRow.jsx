import { useTranslation } from 'react-i18next';
import { memo, useEffect, useRef } from 'react';
import { api } from '@/api/client';
import { useAuth } from '@/contexts/AuthContext';
import { Link } from '@/lib/router';
import { itemTitle, yearOf } from '@/lib/items';
import { highlight, snippetAround } from '@/lib/highlight';
import { AuthorLinks } from '@/features/authors/AuthorLinks';
import { RecordRow } from '@/components/glass/data';
import { InlineAction } from '@/components/glass/toolbar';

export const ArticleRow = memo(function ArticleRow({
  item,
  selected,
  query,
  onSelect,
  showSnippet,
}) {
  const { t } = useTranslation('item');
  const { canEdit, ready } = useAuth();
  const intent = useRef(null);
  const cancelPrefetch = () => clearTimeout(intent.current);
  useEffect(() => () => clearTimeout(intent.current), [item.key, selected, canEdit, ready]);
  function prefetch() {
    if (!ready || selected || canEdit || item.itemType || navigator.connection?.saveData) return;
    cancelPrefetch();
    intent.current = setTimeout(() => api.prefetchItem(item.key), 150);
  }
  const { fields = {}, creators } = item;
  const title = itemTitle(item, t);
  const journal = fields.publicationTitle || fields.proceedingsTitle;
  const year = yearOf(fields.date);
  const abstract = fields.abstractNote?.trim();
  const snippet =
    showSnippet &&
    (snippetAround(abstract, query) ||
      (item.fulltextHit && item.fulltextSnippet) ||
      (abstract?.length > 160 ? `${abstract.slice(0, 160)}…` : abstract));
  return (
    <RecordRow
      className={showSnippet ? 'search-row' : undefined}
      itemKey={item.key}
      selected={selected}
    >
      <div className="list-copy">
        {onSelect ? (
          <InlineAction
            className="record-title"
            aria-pressed={selected}
            title={title}
            onMouseEnter={prefetch}
            onMouseLeave={cancelPrefetch}
            onFocus={prefetch}
            onBlur={cancelPrefetch}
            onClick={() => onSelect(item.key, item)}
          >
            <span>{highlight(title, query)}</span>
          </InlineAction>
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
