import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JOURNAL_META } from '../web/features/journals/journal-meta.js';
import ais from '../server/internal/catalog/lists/ais/v1.json' with { type: 'json' };

test('offline shelf uses the AIS edition order and complete display metadata', () => {
  assert.equal(ais.members.length, 11);
  assert.deepEqual(
    JOURNAL_META.map(({ name }) => name),
    ais.members,
  );
  assert.ok(ais.members.includes('Information & Management'));
  for (const journal of JOURNAL_META) {
    assert.ok(journal.abbr);
    assert.ok(journal.publisher);
    assert.match(journal.homepage, /^https:\/\//);
  }
  assert.equal(JOURNAL_META.find(({ abbr }) => abbr === 'JIT').publisher, 'SAGE');
});
