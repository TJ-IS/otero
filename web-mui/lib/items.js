// Shared helpers for displaying items.

import i18n from '../i18n/index.js';
import { JOURNAL_META } from './journal-meta.js';

export const ITEM_TYPES = [
  'journalArticle',
  'preprint',
  'book',
  'bookSection',
  'conferencePaper',
  'thesis',
  'report',
  'document',
];

export function getItemTypeLabel(type) {
  if (!type) return '';
  const key = `item:type.${type}`;
  const translated = i18n.t(key);
  return translated === key ? type : translated;
}

// Backward-compatible map: ITEM_TYPE_LABELS[type] resolves via i18n.
export const ITEM_TYPE_LABELS = new Proxy(
  {},
  {
    get(_, type) {
      return getItemTypeLabel(type);
    },
  },
);

// Compatibility exports for legacy AIS callers. Live journal pickers use useScope().
export const AIS_BASKET_JOURNALS = JOURNAL_META.map(({ name }) => name);

export const UNFILED = '待归档';

export const ALLOWED_PUBLICATION_TITLES = [...AIS_BASKET_JOURNALS, UNFILED];

export function creatorDisplay(c) {
  if (c.fieldMode === 1 || !c.firstName) return c.lastName || c.name || '';
  return `${c.lastName || ''}, ${c.firstName || ''}`.trim(', ');
}

export function creatorsList(creators) {
  return (creators || []).map(creatorDisplay).join('; ');
}

const YEAR_RE = /\b(1[5-9]|20)\d{2}\b/;

export function yearOf(dateStr) {
  if (!dateStr) return '';
  const m = String(dateStr).match(YEAR_RE);
  return m ? m[0] : '';
}

export function itemTitle(item) {
  return item?.fields?.title || i18n.t('item:untitled');
}

// Compact citation-style locator: "卷(期): 页码", e.g. "12(3): 45-67".
// Each part is optional — omit gracefully when a field is absent.
export function volumeIssuePages(fields) {
  const volume = fields?.volume?.trim();
  const issue = fields?.issue?.trim();
  const pages = fields?.pages?.trim();
  let vi = '';
  if (volume) vi = volume;
  if (issue) vi = vi ? `${vi}(${issue})` : `(${issue})`;
  if (vi && pages) return `${vi}: ${pages}`;
  return vi || pages || '';
}

// Human-readable label for the active list filter.
export function filterTitle(filter, collections, translate = i18n.t) {
  if (!filter) return translate('item:filterLabel.all');
  if (filter.search) {
    return translate('item:filterLabel.search', { query: filter.search });
  }
  if (filter.journal) {
    const name = filter.journal === UNFILED ? translate('common:unfiled') : filter.journal;
    return filter.year ? `${name} · ${filter.year}` : name;
  }
  if (filter.collection) {
    const c = collections?.find((c) => c.key === filter.collection);
    return c?.name || translate('item:filterLabel.collection');
  }
  if (filter.year) {
    return translate('item:filterLabel.year', { year: filter.year });
  }
  return translate('item:filterLabel.all');
}
