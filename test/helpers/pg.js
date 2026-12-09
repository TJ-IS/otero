/**
 * Shared PostgreSQL test bootstrap.
 *
 * IMPORTANT: This helper NEVER truncates, drops, or deletes library data.
 * A previous TRUNCATE … CASCADE here wiped the remote production DB when
 * DATABASE_URL pointed at it. Do not reintroduce wipe/reset SQL.
 */
import { initDb, closeDb, setPool, queryOne } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrate.js';
import { seed } from '../../src/db/seed.js';
import { clearSchemaCaches } from '../../src/repositories/itemRepo.js';

/**
 * The production library holds tens of thousands of real records. The suite
 * mutates whatever database it is pointed at (that is how it wiped the remote
 * library once), so refuse to run against a corpus this large.
 *
 * Override deliberately with OTERO_ALLOW_LARGE_TEST_DB=1.
 */
const MAX_TEST_ITEMS = 5000;

async function assertNotProductionDb() {
  if (/^(1|true|yes)$/i.test(process.env.OTERO_ALLOW_LARGE_TEST_DB || '')) return;

  // Runs before migrations/seed so an accidental production target is caught
  // before anything is written.
  const row = await queryOne('SELECT count(*)::int AS n FROM items');
  const count = row?.n ?? 0;
  if (count > MAX_TEST_ITEMS) {
    throw new Error(
      `Refusing to run tests against a database with ${count} items (> ${MAX_TEST_ITEMS}).\n` +
        'This looks like a real library, and the suite writes to it.\n' +
        'Point DATABASE_URL at a throwaway instance (see .env.test.example),\n' +
        'or set OTERO_ALLOW_LARGE_TEST_DB=1 to override deliberately.',
    );
  }
}

/**
 * Ensure schema + dictionary seed exist. Idempotent. Does not touch items.
 */
export async function prepareTestDb() {
  clearSchemaCaches();
  await initDb();
  await assertNotProductionDb();
  await runMigrations();
  await seed();
  clearSchemaCaches();
}

/**
 * @deprecated Alias of prepareTestDb. Kept so older test imports still work.
 * Does NOT wipe the database.
 */
export async function resetTestDb() {
  return prepareTestDb();
}

export { closeDb, setPool };
