import { useMemo } from 'react';
import { usePreload } from '@/hooks/usePreload';
import { api, fulltextPath } from '@/api/client';
import { useAuth } from '@/contexts/AuthContext';
import { useAsync } from '@/hooks/useAsync';

function textFormat(row) {
  if (row?.state !== 'done') return null;
  if (row.markdown?.trim()) return 'markdown';
  if (row.plainText?.trim()) return 'plainText';
  return null;
}

async function loadRenderer(withMath) {
  const [markdown, math] = await Promise.all([
    import('./FulltextMarkdown'),
    withMath ? import('./MathMarkdown') : null,
  ]);
  return { FulltextMarkdown: markdown.FulltextMarkdown, MathMarkdown: math?.MathMarkdown };
}

export function useFulltext(itemKey, scope, hasFullText) {
  const { canEdit, ready } = useAuth();
  usePreload(hasFullText ? fulltextPath(itemKey) : null, scope);
  const query = useAsync(
    (signal) => api.getFulltext(itemKey, { signal, scope, reuse: !canEdit }),
    [itemKey, scope, canEdit],
    { enabled: ready },
  );
  const format = textFormat(query.data);
  const markdown = format === 'markdown' ? query.data.markdown : '';
  const withMath = useMemo(() => /\$\$|\$[^$\n]+\$|\\\(|\\\[/.test(markdown), [markdown]);
  // Start the parser alongside a known full text. Only formulae need KaTeX.
  const renderer = useAsync(() => loadRenderer(withMath), [withMath], {
    enabled: format === 'markdown' || (query.loading && Boolean(hasFullText)),
  });
  return {
    ...query,
    renderer,
    withMath,
    loading: query.loading || !ready,
    scope,
    format,
  };
}
