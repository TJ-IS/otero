import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { prepareTestDb, closeDb } from './helpers/pg.js';
import { getPool } from '../src/db/connection.js';
import { applyCatalog, backfill, loadCatalog, validateCatalog } from '../src/catalog/catalog.js';
import { JOURNAL_WHITELIST } from '../src/services/journalWhitelist.js';

before(prepareTestDb);
after(closeDb);

test('the default editions are complete and the union deduplicates shared journals', () => {
  const active = loadCatalog().versions.filter((v) => v.to === null);
  const lists = Object.fromEntries(active.map((v) => [v.code, v]));
  assert.deepEqual(lists.AIS.members, JOURNAL_WHITELIST);
  assert.equal(lists.UTD24.members.length, 24);
  assert.equal(lists.FT50.version, '2026');
  assert.equal(lists.FT50.members.length, 50);
  assert.equal(new Set(active.flatMap((v) => v.members)).size, 59);
});

test('ambiguous titles, invalid ISSNs and overlapping editions fail validation', () => {
  const catalog = loadCatalog();
  const [a, b] = catalog.journals;
  a.aliases.push(b.title);
  assert.throws(() => validateCatalog(catalog), /Ambiguous journal/);
  a.aliases.pop();
  a.issns.push({ issn: '1234-5678', kind: 'print' });
  assert.throws(() => validateCatalog(catalog), /ISSN/);
  a.issns.pop();
  catalog.versions.find((v) => v.code === 'FT50' && v.to).to = '2026-12-31';
  assert.throws(() => validateCatalog(catalog), /overlapping dates/);
});

test('catalogue additions, aliases, ISSNs and conflicting evidence survive repeated updates', async () => {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const catalog = loadCatalog();
    const [first, other] = catalog.journals;
    first.aliases.push('Otero Synthetic Journal');
    catalog.versions.push({
      ...catalog.versions[0],
      name: 'Synthetic list',
      code: 'SYNTHETIC',
      members: [first.title],
    });
    await applyCatalog(client, validateCatalog(catalog));
    await applyCatalog(client, catalog);
    const members = await client.query(
      "SELECT journal_id FROM catalog_members WHERE scope='synthetic'",
    );
    assert.equal(members.rowCount, 1);
    const id = members.rows[0].journal_id;
    const key = `synthetic-${Date.now()}`;
    const {
      rows: [item],
    } = await client.query(
      `INSERT INTO items(key,"itemTypeID") SELECT $1,"itemTypeID" FROM "itemTypes"
        WHERE "typeName"='journalArticle' RETURNING "itemID"`,
      [key],
    );
    async function set(field, value) {
      await client.query(
        `WITH v AS (
          INSERT INTO "itemDataValues"(value) VALUES($1)
          ON CONFLICT (md5(value)) DO UPDATE SET value=excluded.value RETURNING "valueID"
        ) INSERT INTO "itemData"("itemID","fieldID","valueID")
          SELECT $2,"fieldID","valueID" FROM fields CROSS JOIN v WHERE "fieldName"=$3
          ON CONFLICT ("itemID","fieldID") DO UPDATE SET "valueID"=excluded."valueID"`,
        [value, item.itemID, field],
      );
      const result = await client.query('SELECT journal_id FROM items WHERE key=$1', [key]);
      return result.rows[0].journal_id;
    }
    assert.equal(await set('publicationTitle', ' Otero-SYNTHETIC   Journal '), id);
    assert.equal(await set('publicationTitle', 'Unknown synthetic journal'), null);
    assert.equal(await set('ISSN', first.issns[0].issn.replace('-', '')), id);
    assert.equal(await set('publicationTitle', other.title), null);
    assert.ok((await backfill(client)).review.some((r) => r.key === key && r.conflict));
    assert.equal(await set('publicationTitle', first.title), id);
    await client.query('UPDATE items SET journal_id=NULL WHERE key=$1', [key]);
    const preview = await backfill(client);
    assert.ok(preview.matched > 0);
    assert.equal((await backfill(client, true)).matched, preview.matched);
    assert.equal((await backfill(client)).matched, 0);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});
