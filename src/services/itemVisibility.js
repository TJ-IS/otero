import { requestScope } from '../catalog/scope.js';
import { Item } from '../models/Item.js';
import { classifyJournal, UNFILED } from './journalWhitelist.js';

// The catalogue middleware scopes all callers. Editors can also see incomplete metadata.
export function publicItemScope(req) {
  return req.auth?.canEdit ? {} : { basketOnly: true, requireDoiForArticles: true };
}

export function isEditorRequest(req) {
  return Boolean(req.auth?.canEdit);
}

// Keep the legacy helper name for callers outside the HTTP application.
export function isBasketVisibleItem(item) {
  if (!item || item.deleted || item.parentItemID != null) return false;
  const scope = requestScope();
  if (
    scope
      ? !scope.journals.some((j) => j.id === item.journalId)
      : classifyJournal(item.getField('publicationTitle')) === UNFILED
  )
    return false;
  if (item.itemType === 'journalArticle' && !String(item.getField('DOI') || '').trim()) {
    return false;
  }
  return true;
}

/**
 * True when this request must not see `item`. Missing items are hidden
 * so callers can return a uniform 404.
 */
export function hideFromPublic(req, item) {
  if (isEditorRequest(req)) {
    const scope = requestScope();
    if (!scope || scope.code === 'maintenance') return false;
    return Boolean(
      item?.deleted ||
      item?.parentItemID != null ||
      !scope.journals.some((j) => j.id === item?.journalId),
    );
  }
  return !isBasketVisibleItem(item);
}

export async function hideKeyFromPublic(req, key) {
  const item = await Item.loadByKey(key);
  return hideFromPublic(req, item);
}

/**
 * Attachment keys belong to child items. Visibility follows the parent
 * (or the item itself if it is already top-level).
 */
export async function hideAttachmentKeyFromPublic(req, attachmentKey) {
  const item = await Item.loadByKey(attachmentKey);
  if (!item || item.deleted) return true;
  if (item.parentItemID != null) {
    const parent = await Item.loadById(item.parentItemID);
    return hideFromPublic(req, parent);
  }
  return hideFromPublic(req, item);
}
