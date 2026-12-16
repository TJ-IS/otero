import { readFileSync } from 'node:fs';

// Legacy AIS-only tools use the original edition. HTTP queries resolve the
// selected edition from catalog_members and match items by journal_id.
const ais = new URL('../catalog/lists/ais/v1.json', import.meta.url);
export const JOURNAL_WHITELIST = JSON.parse(readFileSync(ais, 'utf8')).members;

export const UNFILED = '待归档';

const WHITELIST_SET = new Set(JOURNAL_WHITELIST);

// Returns the journal name if pubTitle is in the whitelist, otherwise UNFILED.
// null/undefined/empty publicationTitle also maps to UNFILED.
export function classifyJournal(pubTitle) {
  if (!pubTitle) return UNFILED;
  return WHITELIST_SET.has(pubTitle) ? pubTitle : UNFILED;
}
