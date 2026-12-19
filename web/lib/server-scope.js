import { getOpen } from './api';
import { DEFAULT_SCOPE, EDITOR_HINT_COOKIE, SCOPE_COOKIE } from './scope';
import { JOURNAL_META } from '@/features/journals/journal-meta';
import { cookieValue } from './locales';

// Keep the original shelf available during rolling upgrades of the API.
export async function serverCatalog() {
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
}

function validScope(value) {
  return typeof value === 'string' && /^[a-z][a-z0-9_-]*$/.test(value) ? value : DEFAULT_SCOPE;
}

export function preferredScope(request) {
  return validScope(cookieValue(request.headers.get('cookie'), SCOPE_COOKIE));
}

export function requestScope(request, catalog) {
  const requested = new URL(request.url).searchParams.get('scope') || preferredScope(request);
  const code = validScope(requested);
  if (code === 'maintenance') return code;
  return catalog.find((scope) => scope.code === code)?.code || DEFAULT_SCOPE;
}

// An editor can open DOI-less items via the authenticated client. Never embed
// private data in server-rendered metadata or trust a cookie for authorization.
export function allowPrivateShell(request, scope) {
  return (
    scope === 'maintenance' ||
    cookieValue(request.headers.get('cookie'), EDITOR_HINT_COOKIE) === '1'
  );
}
