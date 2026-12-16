'use client';

import { useCallback, useRef, useLayoutEffect } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArticleRow } from './ArticleRow';

// Both browsers scroll their column. The preview and search summary stay outside the list.
export function ArticleList({ items, query, selectedKey, onSelect, showSnippet = false, restore }) {
  const list = useRef(null);
  const getScrollElement = useCallback(
    () => list.current?.closest('.library-results, .search-body'),
    [],
  );
  const getItemKey = useCallback((index) => items[index].key, [items]);
  const rows = useVirtualizer({
    count: items.length,
    getScrollElement,
    getItemKey,
    estimateSize: () => (showSnippet ? 146 : 104),
    overscan: 6,
    initialOffset: restore?.scroll || 0,
  });
  const restoreAnchor = useRef(restore?.anchor);
  useLayoutEffect(() => {
    if (!restoreAnchor.current) return;
    const index = items.findIndex((item) => item.key === restoreAnchor.current);
    restoreAnchor.current = null;
    if (index >= 0) rows.scrollToIndex(index, { align: 'start' });
  }, [items, rows]);
  return (
    <div
      className="list"
      ref={list}
      style={{ height: rows.getTotalSize(), position: 'relative', overflowAnchor: 'none' }}
    >
      {rows.getVirtualItems().map((row) => {
        const item = items[row.index];
        return (
          <div
            key={row.key}
            ref={rows.measureElement}
            data-index={row.index}
            style={{
              position: 'absolute',
              top: 0,
              width: '100%',
              transform: `translateY(${row.start}px)`,
            }}
          >
            <ArticleRow
              item={item}
              query={query}
              selected={selectedKey === item.key}
              onSelect={onSelect}
              showSnippet={showSnippet}
            />
          </div>
        );
      })}
    </div>
  );
}
