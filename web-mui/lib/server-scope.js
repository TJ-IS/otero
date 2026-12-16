import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { getOpen } from './api';
import { DEFAULT_SCOPE, EDITOR_HINT_COOKIE } from './scope';
import { JOURNAL_META } from './journal-meta';

// Keep the original shelf available during rolling upgrades of the API.
export const serverCatalog = cache(async () => {
  const result = await getOpen('/scopes', {}, { optional: true });
  const legacy = {
    code: DEFAULT_SCOPE,
    version: 'v1',
    journalCount: JOURNAL_META.length,
    journals: JOURNAL_META,
  };
  const homepages = new Map(JOURNAL_META.map((j) => [j.name, j.homepage]));
  // Reuse identical objects so React can encode repeated journals across
  // overlapping scopes by reference, preserving edition-specific metadata.
  const journals = new Map();
  function journalInfo(journal) {
    const key = JSON.stringify(journal);
    if (!journals.has(key)) {
      journals.set(key, {
        ...journal,
        homepage: journal.homepage || homepages.get(journal.name),
        abbr:
          journal.abbr ||
          journal.name
            .split(' ')
            .map((part) => part[0])
            .join('')
            .slice(0, 6),
      });
    }
    return journals.get(key);
  }
  return (result?.scopes || [legacy]).map((scope) => ({
    ...scope,
    journals: scope.journals.map(journalInfo),
  }));
});

export const serverScope = cache(async () => {
  const request = await headers();
  const requested = request.get('x-otero-scope');
  if (requested === 'maintenance') return requested;
  const catalog = await serverCatalog();
  return catalog.find((s) => s.code === requested)?.code || DEFAULT_SCOPE;
});

// An editor can open DOI-less items via the authenticated client. Never embed
// private data in server-rendered metadata or trust a cookie for authorization.
export async function allowPrivateShell(scope) {
  return scope === 'maintenance' || (await cookies()).get(EDITOR_HINT_COOKIE)?.value === '1';
}
