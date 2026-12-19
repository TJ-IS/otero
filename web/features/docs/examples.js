const exampleCache = new Map();

export async function examples(scope, version, parentSignal) {
  const cached = exampleCache.get(scope);
  if (cached?.version === version && cached?.expires > Date.now()) return cached.value;
  const signal = AbortSignal.any([parentSignal, AbortSignal.timeout(12000)]);
  async function sample(filters) {
    const params = new URLSearchParams({
      scope,
      resources: '1',
      view: 'compact',
      pageSize: '5',
      ...filters,
    });
    const response = await fetch(`/api/open/v1/articles?${params}`, { signal });
    if (!response.ok) throw new Error(String(response.status));
    return (await response.json()).items.map(({ key, fields, resources, creators }) => ({
      key,
      fields: { DOI: fields?.DOI },
      resources,
      creators,
    }));
  }
  const parsed = await sample({ hasFullText: '1' });
  const items = [...parsed];
  // Check the public endpoint itself. A completed extraction can be plain text only.
  async function available(rows, suffix) {
    for (const item of rows.slice(0, 3)) {
      const key = encodeURIComponent(item.key);
      const params = new URLSearchParams({ scope });
      if (suffix === 'structure') params.set('parts', 'outline');
      const response = await fetch(`/api/open/v1/items/${key}/${suffix}?${params}`, {
        signal,
        cache: 'no-store',
      });
      if (response.ok && suffix === 'structure') {
        const { state, outline } = await response.json();
        if (state === 'done' && outline?.length) return item;
        continue;
      }
      await response.body?.cancel();
      if (response.ok) return item;
      if (response.status !== 404) throw new Error(String(response.status));
    }
  }
  async function findPdf() {
    const candidate = await available(
      parsed.filter((item) => item.resources?.pdf),
      'pdf-url',
    );
    if (candidate) return candidate;
    const others = (await sample({ hasPdf: '1' })).filter(
      (item) => !parsed.some((row) => row.key === item.key),
    );
    items.push(...others);
    return available(
      others.filter((item) => item.resources?.pdf),
      'pdf-url',
    );
  }
  const candidates = parsed.filter((item) => item.resources?.fullText && item.fields.DOI);
  const results = await Promise.allSettled([
    available(candidates, 'markdown'),
    findPdf(),
    available(candidates, 'structure'),
  ]);
  if (!items.length) items.push(...(await sample({})));
  const article = items.find((row) => row.fields.DOI) || items[0];
  const author = items
    .flatMap((row) => row.creators || [])
    .find((a) => a.id && a.lastName && a.creatorType === 'author');
  const [markdown, pdf, structure] = results.map((result) => result.value);
  const incomplete = results.some((result) => result.status === 'rejected');
  const value = { article, author, markdown, pdf, structure, incomplete };
  if (!incomplete && !signal.aborted) {
    exampleCache.set(scope, { version, value, expires: Date.now() + 300000 });
  }
  return value;
}

export function exampleCommand(endpoint, base, scope, journal, samples) {
  const { article, author, markdown, pdf, structure } = samples || {};
  const id = endpoint.id;
  const item = id.endsWith('-pdf')
    ? pdf
    : id.endsWith('-md')
      ? markdown
      : id === 'by-key-structure'
        ? structure
        : article;
  const path = endpoint.path
    .replace(':key', encodeURIComponent(item?.key || 'ITEM_KEY'))
    .replace(':id', String(author?.id || 'AUTHOR_ID'));
  const params = new URLSearchParams();
  if (!['scopes', 'skill'].includes(id)) params.set('scope', scope);
  if (['scopes', 'articles', 'search', 'author-items'].includes(id)) params.set('view', 'compact');
  if (['articles', 'search', 'author-items'].includes(id)) params.set('resources', '1');
  if (id === 'by-key-structure') params.set('parts', 'outline');
  if (id === 'articles') {
    params.set('q', 'digital transformation');
    params.set('searchIn', 'titleAbstract');
    params.set('match', 'phrase');
    params.set('pageSize', '10');
  }
  if (id === 'articles-export') {
    params.set('format', 'bibtex');
    params.set('q', article?.fields?.DOI || 'DOI_VALUE');
  }
  if (id === 'by-key-export') params.set('format', 'ris');
  if (id.startsWith('by-doi')) params.set('doi', item?.fields?.DOI || 'DOI_VALUE');
  if (['search', 'authors'].includes(id)) params.set('q', author?.lastName || 'AUTHOR_NAME');
  if (['facets', 'stats-timeline', 'missing-pdf-dois'].includes(id) && journal)
    params.set('journal', journal);
  if (id === 'by-key' || id === 'by-doi') params.set('resources', '1');
  const url = `${base}${path}${params.size ? `?${params}` : ''}`;
  return {
    text: `curl ${id === 'articles-export' ? '-OJ ' : ''}"${url}"`,
    template: /ITEM_KEY|AUTHOR_ID|AUTHOR_NAME|DOI_VALUE/.test(url),
  };
}
