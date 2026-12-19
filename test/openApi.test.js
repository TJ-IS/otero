import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { prepareTestDb, closeDb } from './helpers/pg.js';
import { buildApp } from '../src/api/server.js';
import { Item } from '../src/models/Item.js';
import { insertAttachment } from '../src/repositories/itemRepo.js';
import { JOURNAL_WHITELIST } from '../src/services/journalWhitelist.js';

const createdKeys = [];
const tag = `open-api-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
let app;

async function makeItem({
  title,
  journal = JOURNAL_WHITELIST[0],
  date = '2024',
  doi,
  creator,
} = {}) {
  const item = new Item();
  await item.setItemType('journalArticle');
  item.setField('title', title || tag);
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

test('open item endpoints expose Basket items by key and reject unfiled items', async () => {
  const visible = await makeItem({
    title: `${tag} visible`,
    doi: `10.9999/${tag}`,
    creator: { firstName: 'Grace', lastName: `Hopper-${tag}` },
  });
  const hidden = await makeItem({ title: `${tag} hidden`, journal: `Outside Journal ${tag}` });

  const detail = await request(app).get(`/api/open/v1/items/${visible.key}`).expect(200);
  assert.equal(detail.body.item.key, visible.key);
  assert.equal(detail.body.item.fields.title, `${tag} visible`);

  await request(app).get(`/api/open/v1/items/${hidden.key}`).expect(404);
  await request(app).get('/api/open/v1/items/DOESNOTEXIST').expect(404);

  const missingDoi = await makeItem({ title: `${tag} no-doi`, doi: null });
  await request(app).get(`/api/open/v1/items/${missingDoi.key}`).expect(404);
});

test('open item export supports BibTeX and RIS and validates format', async () => {
  const item = await makeItem({ title: `${tag} export`, doi: `10.9999/${tag}-export` });

  const bib = await request(app)
    .get(`/api/open/v1/items/${item.key}/export`)
    .query({ format: 'bibtex' })
    .expect(200);
  assert.match(bib.text, /@article\{/);
  assert.match(bib.text, new RegExp(tag));

  const ris = await request(app)
    .get(`/api/open/v1/items/${item.key}/export`)
    .query({ format: 'ris' })
    .expect(200);
  assert.match(ris.text, /^TY {2}- JOUR/m);
  assert.match(ris.text, /ER {2}-/);

  await request(app)
    .get(`/api/open/v1/items/${item.key}/export`)
    .query({ format: 'csv' })
    .expect(400);
});

test('open PDF, markdown and structure endpoints return stable availability states', async () => {
  const item = await makeItem({ title: `${tag} assets` });
  const attachment = new Item();
  await attachment.setItemType('document');
  attachment.setParent(item.id);
  await attachment.save();
  createdKeys.push(attachment.key);
  await insertAttachment({
    itemId: attachment.id,
    parentItemId: item.id,
    linkMode: 0,
    contentType: 'application/pdf',
    path: `attachments/${tag}.pdf`,
  });

  const pdf = await request(app)
    .get(`/api/open/v1/items/${item.key}/pdf-url`)
    .set('X-Forwarded-Proto', 'https,http')
    .set('X-Forwarded-Host', 'papers.example:8443, localhost')
    .expect(200);
  assert.equal(pdf.body.absoluteUrl, 'https://papers.example:8443' + pdf.body.url);
  assert.equal(pdf.body.itemKey, item.key);
  assert.equal(pdf.body.attachmentKey, attachment.key);
  assert.match(
    pdf.body.absoluteUrl,
    new RegExp(`/api/attachments/${attachment.key}/file\\?exp=\\d+&sig=`),
  );
  assert.ok(pdf.body.expiresAt);
  assert.ok(pdf.body.ttlSec > 0);

  await request(app).get(`/api/attachments/${attachment.key}/file`).expect(404);
  const signed = await request(app).get(pdf.body.url);
  assert.ok(signed.status === 200 || signed.body?.error === 'file missing');

  const structure = await request(app).get(`/api/open/v1/items/${item.key}/structure`).expect(200);
  assert.equal(structure.body.itemKey, item.key);
  assert.equal(structure.body.state, 'idle');
  assert.deepEqual(structure.body.outline, []);
  assert.deepEqual(structure.body.references, []);

  const markdown = await request(app).get(`/api/open/v1/items/${item.key}/markdown`).expect(404);
  assert.equal(markdown.body.state, 'idle');
});

test('resource and publication date filters agree with item availability and the timeline', async () => {
  const q = `${tag} availability`;
  const create = async (date, path, deleted = false) => {
    const item = await makeItem({ title: q, date });
    const attachment = new Item();
    await attachment.setItemType('document');
    attachment.setParent(item.id);
    await attachment.save();
    createdKeys.push(attachment.key);
    await insertAttachment({
      itemId: attachment.id,
      parentItemId: item.id,
      linkMode: 0,
      contentType: date === '1962' ? null : 'application/pdf',
      path,
    });
    if (deleted) await attachment.delete();
    return item.key;
  };
  const historical = await create('1962', 'attachments/valid.PDF');
  await request(app).get(`/api/open/v1/items/${historical}/pdf-url`).expect(200);
  const missing = await create('', 'attachments/deleted.pdf', true);
  const invalid = await create('unknown', ' ');
  await request(app).get(`/api/open/v1/items/${missing}/pdf-url`).expect(404);
  await request(app).get(`/api/open/v1/items/${invalid}/pdf-url`).expect(404);
  const articles = async (filters) => {
    const { body } = await request(app)
      .get('/api/open/v1/articles')
      .query({ q, resources: 1, ...filters })
      .expect(200);
    return body;
  };
  const result = await articles({ hasPdf: 'true', hasFullText: 0 });
  assert.equal(result.total, 1);
  assert.equal(result.items[0].key, historical);
  assert.equal(result.items[0].resources.pdf, true);
  const absent = await articles({ hasPdf: 0, hasFullText: 'false' });
  assert.equal(absent.total, 2);
  assert.ok(absent.items.every((row) => !row.resources.pdf && !row.resources.fullText));
  assert.deepEqual(
    (await articles({ yearStatus: 'missing' })).items.map((i) => i.key),
    [missing],
  );
  assert.deepEqual(
    (await articles({ yearStatus: 'invalid' })).items.map((i) => i.key),
    [invalid],
  );
  const { body } = await request(app).get('/api/open/v1/stats/timeline').query({ q }).expect(200);
  assert.deepEqual(body.years, [{ year: 1962, count: 1 }]);
  assert.equal(body.missingYear, 1);
  assert.equal(body.invalidYear, 1);
});

test('open facets and timeline honor search and Basket visibility', async () => {
  await makeItem({ title: `${tag} facet alpha`, date: '2022-04-01' });
  await makeItem({ title: `${tag} facet beta`, date: '2023' });
  await makeItem({ title: `${tag} facet hidden`, date: '2023', journal: `Outside Journal ${tag}` });

  const facets = await request(app)
    .get('/api/open/v1/facets')
    .query({ q: `${tag} facet` })
    .expect(200);
  assert.equal(facets.body.journals.find((row) => row.value === JOURNAL_WHITELIST[0])?.count, 2);
  assert.equal(facets.body.years.find((row) => row.value === 2022)?.count, 1);
  assert.equal(facets.body.years.find((row) => row.value === 2023)?.count, 1);
  assert.equal(facets.body.types.find((row) => row.value === 'journalArticle')?.count, 2);
  assert.ok(Object.hasOwn(facets.body.availability, 'withMarkdown'));

  const timeline = await request(app)
    .get('/api/open/v1/stats/timeline')
    .query({ q: `${tag} facet` })
    .expect(200);
  assert.deepEqual(timeline.body.years, [
    { year: 2022, count: 1 },
    { year: 2023, count: 1 },
  ]);
});

test('missing PDF DOIs are scoped, deduplicated and disappear when a copy gets a PDF', async () => {
  const path = '/api/open/v1/journals/missing-pdf-dois';
  const journal = 'Accounting, Organizations and Society';
  const doi = `10.9999/${tag}-duplicate`;
  const undated = `10.9999/${tag}-undated`;
  const item = await makeItem({ journal, doi, date: '2019' });
  await makeItem({ journal, doi: `https://doi.org/${doi.toUpperCase()}`, date: '2020' });
  await makeItem({ journal, doi: undated, date: '' });
  await makeItem({ doi: `10.9999/${tag}-other-journal` });

  await request(app).get(path).query({ scope: 'ft50' }).expect(400);
  await request(app).get(path).query({ scope: 'ais', journal }).expect(400);
  const missing = async () => {
    const { body } = await request(app).get(path).query({ scope: 'ft50', journal }).expect(200);
    assert.equal(body.journal, journal);
    return body.years.flatMap(({ year, dois }) =>
      dois
        .map((value) => value.toLowerCase())
        .filter((value) => value.includes(tag))
        .map((value) => [year, value]),
    );
  };
  assert.deepEqual(await missing(), [
    [2020, doi],
    [0, undated],
  ]);

  const attachment = new Item();
  await attachment.setItemType('document');
  attachment.setParent(item.id);
  await attachment.save();
  createdKeys.push(attachment.key);
  await insertAttachment({
    itemId: attachment.id,
    parentItemId: item.id,
    linkMode: 0,
    contentType: 'application/pdf',
    path: 'attachments/paper.pdf',
  });
  assert.deepEqual(await missing(), [[0, undated]]);
});

test('open overview counts only Basket items', async () => {
  await makeItem({ title: `${tag} overview visible`, doi: `10.9999/${tag}-overview` });
  await makeItem({ title: `${tag} overview hidden`, journal: `Outside Overview ${tag}` });

  const response = await request(app).get('/api/open/v1/stats/overview').expect(200);
  assert.ok(response.body.totalItems > 0);
  assert.ok(response.body.totalAuthors >= 0);
  assert.ok(response.body.withDoi >= 1);
  assert.ok(response.body.withPdf >= 0);
  assert.ok(response.body.withMarkdown >= 0);
  assert.equal(response.body.journalCount, JOURNAL_WHITELIST.length);
});

test('filtered article export contains only matching Basket records', async () => {
  await makeItem({ title: `${tag} bulk export`, date: '2021' });
  await makeItem({ title: `${tag} bulk hidden`, date: '2021', journal: `Outside Export ${tag}` });

  const response = await request(app)
    .get('/api/open/v1/articles/export')
    .query({ q: `${tag} bulk`, format: 'bibtex' })
    .expect(200);
  assert.equal(response.headers['x-export-count'], '1');
  assert.match(response.text, /bulk export/);
  assert.doesNotMatch(response.text, /bulk hidden/);
});

test('scope follows a record across lists, filtered authors, direct links and citations', async () => {
  const base = '/api/open/v1';
  const { body: catalog } = await request(app).get(`${base}/scopes`).expect(200);
  assert.equal(catalog.defaultScope, 'ais');
  const { body: ft50 } = await request(app).get(`${base}/journals?scope=ft50`).expect(200);
  const journal = 'Accounting, Organizations and Society';
  assert.ok(ft50.journals.some((j) => j.name === journal));
  const doi = `10.1234/${tag}-ft50`;
  const author = `Scholar-${tag}`;
  const item = await makeItem({
    title: `${tag} FT only`,
    journal,
    doi,
    date: '2007',
    creator: { firstName: 'Test', lastName: author },
  });
  const shared = await makeItem({
    title: `${tag} shared`,
    journal: 'MIS Quarterly: Management Information Systems',
  });
  const lookup = (scope) =>
    request(app)
      .get(`${base}/articles`)
      .query({
        scope,
        q: `${tag} shared`,
        resources: 1,
      })
      .expect(200);
  const pages = await Promise.all(['ais', 'ft50', 'utd24', 'all'].map(lookup));
  for (const { body } of pages) {
    assert.equal(body.total, 1);
    assert.equal(body.items[0].key, shared.key);
    assert.deepEqual(body.items[0].resources, {
      journal: 'MIS Quarterly',
      pdf: false,
      fullText: false,
    });
  }
  const filtered = await request(app)
    .get(`${base}/articles`)
    .query({
      scope: 'ft50',
      q: tag,
      journals: `${journal},MIS Quarterly`,
      year: 2007,
    })
    .expect(200);
  assert.deepEqual(
    filtered.body.items.map((r) => r.key),
    [item.key],
  );
  for (const q of [undefined, tag]) {
    const page = await request(app)
      .get(`${base}/articles`)
      .query({ scope: 'ft50', journal, q, year: 2007, page: 99999, pageSize: 1 })
      .expect(200);
    assert.deepEqual(page.body.items, []);
    assert.ok(page.body.total >= 1);
  }
  const byDoi = await request(app)
    .get(`${base}/items/by-doi`)
    .query({ scope: 'ft50', doi, resources: 1 })
    .expect(200);
  assert.equal(byDoi.body.item.key, item.key);
  assert.equal(byDoi.body.item.resources.pdf, false);
  await request(app).get(`${base}/items/by-doi`).query({ doi }).expect(404);
  await request(app).get(`${base}/items/${item.key}/export?scope=ft50`).expect(200);
  await request(app).get(`${base}/items/${item.key}/pdf-url?scope=ft50`).expect(404);
  for (const suffix of ['', '/pdf-url', '/structure', '/export', '/markdown']) {
    await request(app).get(`${base}/items/${item.key}${suffix}`).expect(404);
  }
  const { body: results } = await request(app)
    .get(`${base}/search`)
    .query({ scope: 'ft50', q: author })
    .expect(200);
  const id = results.authors.items[0].id;
  await request(app).get(`${base}/authors/${id}/items?year=2007`).expect(404);
  const empty = await request(app)
    .get(`${base}/authors/${id}/items?scope=ft50&year=2008`)
    .expect(200);
  assert.equal(empty.body.total, 0);
  await request(app).get(`${base}/articles?scope=unknown`).expect(400);
  await request(app).get(`${base}/articles?scope=ais&scope=ft50`).expect(400);
  await request(app).get(`${base}/articles?scope=maintenance`).expect(400);
});
