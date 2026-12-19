import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { prepareTestDb, closeDb } from './helpers/pg.js';
import { buildApp } from '../src/api/server.js';
import { config } from '../src/config.js';
import { Item, Items } from '../src/models/Item.js';
import { execute, nowUtc } from '../src/db/connection.js';
import { upsertFullText } from '../src/repositories/fulltextRepo.js';
import { JOURNAL_WHITELIST } from '../src/services/journalWhitelist.js';

const createdKeys = [];
const tag = `srch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const uniqueToken = `zxqwv${tag.replace(/[^a-z0-9]/gi, '')}`;
let app;

async function makeItem({
  title,
  abstract,
  journal = JOURNAL_WHITELIST[0],
  date = '2024',
  doi,
  creator,
} = {}) {
  const item = new Item();
  await item.setItemType('journalArticle');
  item.setField('title', title || tag);
  if (abstract) item.setField('abstractNote', abstract);
  item.setField('publicationTitle', journal);
  item.setField('date', date);
  if (doi !== null) {
    item.setField('DOI', doi || `10.9999/${tag}-${createdKeys.length + 1}`);
  }
  if (creator) item.addCreator({ ...creator, creatorType: 'author' });
  await item.save();
  createdKeys.push(item.key);
  return item;
}

async function indexPlainText(itemId, plainText) {
  await upsertFullText(itemId, { state: 'done', markdownPath: `${tag}.md` });
  await execute(
    `UPDATE "itemFullText"
     SET "plainText" = $1,
         tsv = to_tsvector('simple', $1),
         "indexedAt" = $2
     WHERE "itemID" = $3`,
    [plainText, nowUtc(), itemId],
  );
}

before(async () => {
  await prepareTestDb();
  app = buildApp();
});

after(async () => {
  for (const key of createdKeys.splice(0)) {
    const item = await Item.loadByKey(key);
    if (item) await item.delete(true);
  }
  await closeDb();
});

test('search matches title, author, and full text with the same predicates', async () => {
  const titleHit = await makeItem({ title: `${tag} title-match ${uniqueToken}meta` });
  const authorHit = await makeItem({
    title: `${tag} author-only`,
    creator: { firstName: 'Ada', lastName: `Lovelace${uniqueToken}` },
  });
  const bodyHit = await makeItem({ title: `${tag} body-only` });
  await indexPlainText(bodyHit.id, `Introduction. This paper studies ${uniqueToken} in detail.`);

  const result = await Items.list({
    search: uniqueToken,
    page: 1,
    pageSize: 20,
    sortField: 'dateModified',
  });
  const keys = result.items.map((it) => it.key);
  assert.ok(keys.includes(titleHit.key), 'title ILIKE should match');
  assert.ok(keys.includes(authorHit.key), 'author ILIKE should match');
  assert.ok(keys.includes(bodyHit.key), 'full-text tsv should match');
  assert.ok(result.total >= 3);

  const bodyRow = result.items.find((it) => it.key === bodyHit.key);
  assert.equal(bodyRow.fulltextHit, true);
  assert.ok(bodyRow.fulltextSnippet);
  assert.match(bodyRow.fulltextSnippet, new RegExp(uniqueToken, 'i'));

  const titleRow = result.items.find((it) => it.key === titleHit.key);
  assert.equal(titleRow.fulltextHit, false);
});

test('search hydrates ts_headline only after pagination', async () => {
  const first = await makeItem({ title: `${tag} page-a` });
  const second = await makeItem({ title: `${tag} page-b` });
  await indexPlainText(first.id, `Unique passage one about ${uniqueToken}page.`);
  await indexPlainText(second.id, `Unique passage two about ${uniqueToken}page.`);

  const page1 = await Items.list({
    search: `${uniqueToken}page`,
    page: 1,
    pageSize: 1,
    sortField: 'dateModified',
  });
  assert.equal(page1.total, 2);
  assert.equal(page1.items.length, 1);
  assert.equal(page1.items[0].fulltextHit, true);
  assert.ok(page1.items[0].fulltextSnippet);
  assert.match(page1.items[0].fulltextSnippet, new RegExp(`${uniqueToken}page`, 'i'));

  const page2 = await Items.list({
    search: `${uniqueToken}page`,
    page: 2,
    pageSize: 1,
    sortField: 'dateModified',
  });
  assert.equal(page2.items.length, 1);
  assert.equal(page2.items[0].fulltextHit, true);
  assert.ok(page2.items[0].fulltextSnippet);
  assert.notEqual(page1.items[0].key, page2.items[0].key);
});

test('open articles browse by date and search stay consistent', async () => {
  const older = await makeItem({ title: `${tag} dated-old`, date: '2011-02-01' });
  const newer = await makeItem({ title: `${tag} dated-new`, date: '2019-08-01' });

  const browse = await request(app)
    .get('/api/open/v1/articles')
    .query({ q: tag, pageSize: 50 })
    .expect(200);
  const keys = browse.body.items.map((it) => it.key);
  assert.ok(keys.includes(older.key));
  assert.ok(keys.includes(newer.key));

  const noQ = await request(app).get('/api/open/v1/articles').query({ pageSize: 5 }).expect(200);
  assert.ok(noQ.body.total > 0);
  assert.ok(noQ.body.items.length <= 5);
  assert.ok(noQ.body.items.every((it) => it.key && it.fields));
});

test('metadata, body, pagination, facets and exports agree on the same papers', async () => {
  const q = `${uniqueToken}rank`;
  const exact = await makeItem({ title: q.toUpperCase() });
  const partial = await makeItem({ title: `Research on ${q}` });
  const author = await makeItem({ creator: { firstName: q, lastName: 'Researcher' } });
  const abstract = await makeItem({
    abstract: 'Context. '.repeat(70) + `Our study addresses <b>${q}s</b>.`,
  });
  const doi = await makeItem({ doi: `10.9999/${q}` });
  const body = await makeItem({ title: `Body only ${tag}` });
  await makeItem({ title: q, doi: null });
  await indexPlainText(exact.id, `Discussion of ${q} in full text.`);
  await indexPlainText(body.id, `This passage discusses ${q} in depth.`);
  const get = async (path, params = {}) =>
    request(app)
      .get(`/api/open/v1/${path}`)
      .query({ q, scope: 'all', ...params })
      .expect(200);
  const { body: result } = await get('articles');
  const keys = result.items.map((item) => item.key);
  assert.equal(result.total, 6);
  const mixed = result.items.find((item) => item.key === exact.key);
  assert.equal(mixed.fulltextHit, true);
  if (config.searchPipeline === 'staged') {
    assert.deepEqual(keys, [exact.key, partial.key, author.key, abstract.key, doi.key, body.key]);
    assert.equal(mixed.fulltextSnippet, null);
    assert.match(result.items.at(-1).fulltextSnippet, new RegExp(q));
    assert.equal(result.items[1].fulltextSnippet, undefined);
  } else {
    assert.match(mixed.fulltextSnippet, new RegExp(q));
  }
  const compact = (await get('search', { view: 'compact' })).body.articles;
  assert.deepEqual(
    compact.items.map((item) => item.key),
    keys,
  );
  const sources = new Map(compact.items.map((item) => [item.key, item.matchedFields]));
  assert.deepEqual(sources.get(exact.key), ['title', 'fullText']);
  assert.deepEqual(sources.get(partial.key), ['title']);
  assert.deepEqual(sources.get(author.key), ['creators']);
  assert.deepEqual(sources.get(abstract.key), ['abstractNote']);
  const snippet = compact.items.find((item) => item.key === abstract.key).snippet;
  assert.ok(
    snippet.text.includes(q + 's') && !snippet.text.includes('<b>') && snippet.text.length <= 240,
  );
  assert.deepEqual(sources.get(doi.key), ['DOI']);
  assert.deepEqual(sources.get(body.key), ['fullText']);
  const last = await get('search', { page: 3, pageSize: 2 });
  assert.deepEqual(
    last.body.articles.items.map((item) => item.key),
    keys.slice(4),
  );
  const overflow = await get('articles', { page: 4, pageSize: 2 });
  assert.deepEqual(overflow.body, { items: [], total: 6, page: 4, pageSize: 2, totalPages: 3 });
  const filters = { hasFullText: 1, year: 2024 };
  const facets = await get('facets', filters);
  assert.equal(facets.body.availability.withDoi, 2);
  const timeline = await get('stats/timeline', filters);
  assert.deepEqual(timeline.body.years, [{ year: 2024, count: 2 }]);
  const exported = await get('articles/export', { ...filters, format: 'ris', pageSize: 1 });
  assert.equal(exported.headers['x-export-count'], '2');
  assert.equal(exported.text.match(/^TY {2}- /gm)?.length, 2);
});

test('staged lookup promotes the DOI or whitespace-normalized title without dropping references', async (t) => {
  if (config.searchPipeline !== 'staged') return t.skip('staged ranking only');
  const doi = `10.9999/${uniqueToken}direct`;
  const url = `https://dx.doi.org/${doi}`;
  const target = await makeItem({ title: `${uniqueToken}   Study`, doi });
  const reference = await makeItem({ title: `References to ${url}` });
  for (const q of [doi, url.toUpperCase(), `${doi}.`, `${uniqueToken} study`]) {
    const { body } = await request(app)
      .get('/api/open/v1/articles')
      .query({ q, scope: 'all' })
      .expect(200);
    assert.equal(body.items[0].key, target.key);
    if (q === doi || q === url.toUpperCase()) {
      assert.deepEqual(
        body.items.map((item) => item.key),
        [target.key, reference.key],
      );
    }
    const keys = await Items.listKeys({ search: q, basketOnly: true, requireDoiForArticles: true });
    assert.deepEqual(keys.sort(), body.items.map((item) => item.key).sort());
  }
});

test('agent topic screening distinguishes split, phrase and indexed body matches', async () => {
  const topic = uniqueToken + 'topic';
  const q = topic + ' credit';
  const split = await makeItem({
    title: topic,
    abstract: 'Preface. '.repeat(60) + 'Credit allocation',
  });
  const pair = await makeItem({
    title: 'Lending',
    abstract: 'Background. '.repeat(60) + q + ' analysis.',
  });
  const body = await makeItem({ title: 'Other' });
  await indexPlainText(body.id, q);
  await indexPlainText(split.id, 'CREDIT between terms ' + topic);
  const get = (path, params = {}) =>
    request(app)
      .get('/api/open/v1/' + path)
      .query({ scope: 'all', q, searchIn: 'titleAbstract', ...params })
      .expect(200);
  const all = (await get('articles', { view: 'compact', resources: 1 })).body;
  assert.deepEqual(
    all.items.map((it) => it.key),
    [split.key, pair.key],
  );
  assert.deepEqual(all.items[0].matchedFields, ['title', 'abstractNote']);
  assert.ok(all.items[0].snippet.text.includes('Credit'));
  assert.equal(all.items[1].snippet.field, 'abstractNote');
  assert.ok(all.items[1].snippet.text.includes(topic) && all.items[1].snippet.text.length <= 240);
  assert.ok(!('abstractNote' in all.items[1].fields));
  const phrase = (await get('articles', { match: 'phrase' })).body;
  assert.equal(phrase.total, 1);
  assert.equal(phrase.items[0].key, pair.key);
  const full = (
    await get('articles', { searchIn: 'fullText', match: 'phrase', view: 'compact', resources: 1 })
  ).body;
  assert.equal(full.total, 1);
  assert.equal(full.items[0].key, body.key);
  assert.equal(full.items[0].resources.fullText, true);
  assert.deepEqual(full.items[0].matchedFields, ['fullText']);
  assert.equal(full.items[0].snippet.field, 'fullText');
  const allInBody = { searchIn: 'fullText', match: 'all' };
  assert.equal((await get('articles', allInBody)).body.total, 2);
  assert.equal((await get('facets', allInBody)).body.availability.withDoi, 2);
  assert.equal((await get('stats/timeline', allInBody)).body.years[0].count, 2);
  const ris = await get('articles/export', { ...allInBody, format: 'ris' });
  assert.equal(ris.headers['x-export-count'], '2');
  assert.equal((await get('facets', { match: 'phrase' })).body.availability.withDoi, 1);
  assert.equal((await get('stats/timeline', { match: 'phrase' })).body.years[0].count, 1);
  assert.equal(
    (await get('articles/export', { format: 'ris', match: 'phrase' })).headers['x-export-count'],
    '1',
  );
});

test('compact articles preserve author identity and errors guide correction', async () => {
  const firstName = uniqueToken + 'First';
  const item = await makeItem({
    title: uniqueToken + 'book',
    creator: { firstName, lastName: 'Rao' },
  });
  const get = (path, query) =>
    request(app)
      .get('/api/open/v1/' + path)
      .query({ scope: 'all', ...query });
  const { body } = await get('authors', { q: firstName + ' Rao' }).expect(200);
  const author = body.items[0];
  const reverse = await get('authors', { q: author.name }).expect(200);
  assert.deepEqual(reverse.body, body);
  const papers = await get('authors/' + author.id + '/items', {
    view: 'compact',
    resources: '1',
  }).expect(200);
  assert.equal(papers.body.items[0].key, item.key);
  assert.equal(papers.body.items[0].creators[0].id, author.id);
  assert.ok(!('matchedFields' in papers.body.items[0]));
  for (const [param, query] of [
    ['journal', { journal: 'MISQ' }],
    ['hasFullText', { hasFullText: 'yes' }],
    ['yearStatus', { yearStatus: 'bad' }],
    ['year', { year: '2020-2022' }],
    ['yearFrom', { yearFrom: '2020', yearTo: '2019' }],
    ['resources', { resources: 'maybe' }],
    ['match', { q: 'topic', searchIn: 'titleAbstract', match: 'other' }],
    ['q', { searchIn: 'fullText', q: '  ' }],
    ['searchIn', { match: 'phrase' }],
    ['view', { view: 'other' }],
  ]) {
    const response = await get('articles', query).expect(400);
    assert.equal(response.body.param, param);
    assert.ok(response.body.code && response.body.hint && response.body.error);
    if (param === 'journal') assert.deepEqual(response.body.suggestions, ['MIS Quarterly']);
  }
});
