package store

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
)

// FullTextRow is one itemFullText row plus the fields the API exposes.
type FullTextRow struct {
	ItemID         int
	State          string
	MineruBatchID  *string
	ModelVersion   *string
	ExtractedPages *int
	TotalPages     *int
	MarkdownPath   *string
	AssetDir       *string
	ErrCode        *string
	ErrMsg         *string
	SubmittedAt    *string
	CompletedAt    *string
}

// GetFullTextRowByKey ports getFullTextRowByKey(): it joins items so the
// lookup is by the public item key rather than the internal ID.
func (s *Store) GetFullTextRowByKey(ctx context.Context, key string) (*FullTextRow, error) {
	const q = `
    SELECT f."itemID", f.state, f."mineruBatchId", f."modelVersion", f."extractedPages",
           f."totalPages", f."markdownPath", f."assetDir", f."errCode", f."errMsg",
           f."submittedAt", f."completedAt"
    FROM "itemFullText" f
    JOIN items i ON i."itemID" = f."itemID"
    WHERE i.key = $1`

	var r FullTextRow
	err := s.pool.QueryRow(ctx, q, key).Scan(
		&r.ItemID, &r.State, &r.MineruBatchID, &r.ModelVersion, &r.ExtractedPages,
		&r.TotalPages, &r.MarkdownPath, &r.AssetDir, &r.ErrCode, &r.ErrMsg,
		&r.SubmittedAt, &r.CompletedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &r, nil
}

// FindPDFAttachmentByItemID ports findPdfAttachmentByItemId(): the first PDF
// attachment key for a parent item, oldest first.
//
// The path predicate matches the Node query exactly; it is an OR over the two
// ways a row can indicate a PDF (contentType or the stored extension).
func (s *Store) FindPDFAttachmentByItemID(ctx context.Context, parentItemID int) (string, error) {
	const q = `
    SELECT i.key
    FROM "itemAttachments" a
    JOIN items i ON i."itemID" = a."itemID"
    WHERE a."parentItemID" = $1
      AND i.deleted = 0
      AND a.path IS NOT NULL
      AND (
        lower(COALESCE(a."contentType", '')) LIKE '%pdf%'
        OR lower(COALESCE(a.path, '')) LIKE '%.pdf'
      )
    ORDER BY i."dateAdded" ASC
    LIMIT 1`

	var key string
	err := s.pool.QueryRow(ctx, q, parentItemID).Scan(&key)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	return key, nil
}

// AttachmentPath returns the stored object path for an attachment key.
func (s *Store) AttachmentPath(ctx context.Context, key string) (string, string, error) {
	const q = `
    SELECT a.path, COALESCE(a."contentType", '')
    FROM "itemAttachments" a
    JOIN items i ON i."itemID" = a."itemID"
    WHERE i.key = $1 AND i.deleted = 0 AND a.path IS NOT NULL
    LIMIT 1`

	var p, ct string
	err := s.pool.QueryRow(ctx, q, key).Scan(&p, &ct)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", nil
	}
	if err != nil {
		return "", "", err
	}
	return p, ct, nil
}
