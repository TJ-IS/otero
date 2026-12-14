#!/usr/bin/env node
/**
 * Deterministic, re-runnable parity fixtures for the Node/Go integration job.
 * This only touches rows with the fixed PARITY* keys below.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../src/config.js';
import { initDb, closeDb, execute, query, queryOne } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { seed } from '../src/db/seed.js';
import { Item } from '../src/models/Item.js';
import { Collection } from '../src/models/Collection.js';

const ITEM_KEYS = ['PARITY01', 'PARITY02', 'PARITY03', 'PARITY04'];
const COLLECTION_KEY = 'PARITYCO';

async function cleanup() {
  const items = await query('SELECT "itemID" FROM items WHERE key = ANY($1::text[])', [ITEM_KEYS]);
  for (const item of items) {
    await execute('DELETE FROM "itemFullText" WHERE "itemID"=$1', [item.itemID]);
    await execute('DELETE FROM "itemAttachments" WHERE "itemID"=$1', [item.itemID]);
    await execute('DELETE FROM items WHERE "parentItemID"=$1', [item.itemID]);
    await execute('DELETE FROM items WHERE "itemID"=$1', [item.itemID]);
  }
  const collection = await queryOne('SELECT "collectionID" FROM collections WHERE key=$1', [
    COLLECTION_KEY,
  ]);
  if (collection) {
    await execute('DELETE FROM "collectionItems" WHERE "collectionID"=$1', [
      collection.collectionID,
    ]);
    await execute('DELETE FROM collections WHERE "collectionID"=$1', [collection.collectionID]);
  }
  for (const key of ITEM_KEYS) {
    fs.rmSync(path.join(config.storageDir, key.slice(0, 2), key), {
      recursive: true,
      force: true,
    });
  }
}

async function makeItem(key, { title, journal, year, doi, creator }) {
  const item = new Item({ key });
  await item.setItemType('journalArticle');
  item.setField('title', title);
  item.setField('publicationTitle', journal);
  item.setField('date', String(year));
  item.setField('DOI', doi);
  item.addCreator({ firstName: 'Parity', lastName: creator, creatorType: 'author' });
  item.addCreator({ firstName: 'Shared', lastName: 'Collaborator', creatorType: 'author' });
  await item.save();
  return item;
}

async function seedFulltext(itemId, key) {
  const assetDir = `${key.slice(0, 2)}/${key}/fulltext`;
  const absoluteDir = path.join(config.storageDir, assetDir);
  fs.mkdirSync(path.join(absoluteDir, 'images'), { recursive: true });
  fs.writeFileSync(
    path.join(absoluteDir, 'full.md'),
    '# Parity Fulltext\n\nBody text.\n\n![figure](images/fig.png)\n',
  );
  fs.writeFileSync(
    path.join(absoluteDir, 'content_list.json'),
    JSON.stringify([
      { type: 'text', text: 'Parity Fulltext', text_level: 1, page_idx: 0 },
      {
        type: 'image',
        img_path: 'images/fig.png',
        image_caption: ['Parity figure'],
        page_idx: 0,
      },
    ]),
  );
  fs.writeFileSync(path.join(absoluteDir, 'images', 'fig.png'), 'parity-png');
  await execute(
    `INSERT INTO "itemFullText" (
       "itemID", state, "modelVersion", "markdownPath", "assetDir",
       "submittedAt", "completedAt", "plainText", tsv, "indexedAt"
     ) VALUES (
       $1, 'done', 'vlm', $2, $3,
       '2026-01-01 00:00:00', '2026-01-01 00:00:01',
       'Parity Fulltext Body text', to_tsvector('simple', 'Parity Fulltext Body text'),
       '2026-01-01 00:00:01'
     )`,
    [itemId, `${assetDir}/full.md`, assetDir],
  );
}

async function main() {
  await initDb();
  await runMigrations();
  await seed();
  await cleanup();

  const collection = new Collection({ key: COLLECTION_KEY, name: 'Parity Collection' });
  await collection.save();

  const alpha = await makeItem('PARITY01', {
    title: 'Parity Alpha',
    journal: 'MIS Quarterly',
    year: 2020,
    doi: '10.9999/parity-alpha',
    creator: 'Alpha',
  });
  await makeItem('PARITY02', {
    title: 'Parity Beta',
    journal: 'Information Systems Research',
    year: 2021,
    doi: '10.9999/parity-beta',
    creator: 'Beta',
  });
  await makeItem('PARITY03', {
    title: 'Parity Gamma',
    journal: 'MIS Quarterly',
    year: 2022,
    doi: '10.9999/parity-gamma',
    creator: 'Gamma',
  });
  await makeItem('PARITY04', {
    title: 'Parity Hidden',
    journal: 'Other Journal',
    year: 2023,
    doi: '10.9999/parity-hidden',
    creator: 'Hidden',
  });
  await collection.addItem(alpha.id);
  await seedFulltext(alpha.id, 'PARITY01');
  console.log(`Parity fixture ready: ${ITEM_KEYS.join(', ')}`);
}

try {
  await main();
} finally {
  await closeDb();
}
