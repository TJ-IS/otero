import { closeDb, initDb } from '../db/connection.js';
import { applyCatalog, backfill, catalogDiff, catalogTransaction, loadCatalog } from './catalog.js';

const [command, code, version] = process.argv.slice(2);
async function run() {
  const catalog = loadCatalog();
  if (command === 'validate') {
    const active = catalog.versions.filter((v) => !v.to);
    return {
      ...Object.fromEntries(active.map((v) => [v.code, v.members.length])),
      all: new Set(active.flatMap((v) => v.members)).size,
    };
  }
  await initDb();
  return catalogTransaction(async (client) => {
    if (command === 'backfill') return backfill(client, code === '--apply');
    if (command === 'rollback') {
      const { rowCount } = await client.query(
        `UPDATE journal_lists l SET pinned_label=NULLIF($2,'current')
        WHERE list_code=upper($1) AND EXISTS (SELECT FROM journal_list_versions v WHERE v.list_code=l.list_code AND
        CASE WHEN $2='current' THEN v.valid_to IS NULL ELSE v.label=$2 END)`,
        [code, version],
      );
      if (!rowCount) throw Error('Specify a list code and existing version label or current');
      return { code, version };
    }
    const diff = await catalogDiff(client, catalog);
    if (command === 'apply') await applyCatalog(client, catalog);
    else if (command !== 'diff') throw Error('Unknown command');
    return diff;
  });
}
try {
  console.log(JSON.stringify(await run(), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await closeDb();
}
