package store

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"
)

// GetFullTextRow returns one row by internal item ID.
func (s *Store) GetFullTextRow(ctx context.Context, itemID int) (*FullTextRow, error) {
	const q = `
    SELECT "itemID", state, "mineruBatchId", "modelVersion", "extractedPages",
           "totalPages", "markdownPath", "assetDir", "errCode", "errMsg",
           "submittedAt", "completedAt", "dateModified", "plainText",
           tsv::text, "indexedAt"
    FROM "itemFullText" WHERE "itemID" = $1`
	row := s.pool.QueryRow(ctx, q, itemID)
	return scanFullTextRow(row, false)
}

// UpsertFullTextSubmission creates or resets a queued/direct submission row.
func (s *Store) UpsertFullTextSubmission(
	ctx context.Context,
	itemID int,
	state string,
	batchID *string,
	modelVersion string,
	submittedAt string,
) error {
	const q = `
    INSERT INTO "itemFullText" (
      "itemID", state, "mineruBatchId", "modelVersion", "extractedPages",
      "totalPages", "markdownPath", "assetDir", "errCode", "errMsg",
      "submittedAt", "completedAt", "dateModified"
    ) VALUES ($1,$2,$3,$4,NULL,NULL,NULL,NULL,NULL,NULL,$5,NULL,$6)
    ON CONFLICT ("itemID") DO UPDATE SET
      state = EXCLUDED.state,
      "mineruBatchId" = EXCLUDED."mineruBatchId",
      "modelVersion" = EXCLUDED."modelVersion",
      "extractedPages" = NULL,
      "totalPages" = NULL,
      "markdownPath" = NULL,
      "assetDir" = NULL,
      "errCode" = NULL,
      "errMsg" = NULL,
      "submittedAt" = EXCLUDED."submittedAt",
      "completedAt" = NULL,
      "dateModified" = EXCLUDED."dateModified"`
	_, err := s.pool.Exec(ctx, q, itemID, state, batchID, modelVersion, submittedAt, nowUTC())
	return err
}

// MarkFullTextPending records a successful MinerU submit.
func (s *Store) MarkFullTextPending(ctx context.Context, itemID int, batchID string) error {
	_, err := s.pool.Exec(ctx, `
      UPDATE "itemFullText"
      SET state='pending', "mineruBatchId"=$2, "errCode"=NULL, "errMsg"=NULL,
          "dateModified"=$3
      WHERE "itemID"=$1`, itemID, batchID, nowUTC())
	return err
}

// MarkFullTextRetry records a throttled submit retry while keeping the row
// visible in the active queue.
func (s *Store) MarkFullTextRetry(ctx context.Context, itemID int, message string) error {
	_, err := s.pool.Exec(ctx, `
      UPDATE "itemFullText"
      SET state='submitting', "errMsg"=$2, "dateModified"=$3
      WHERE "itemID"=$1`, itemID, message, nowUTC())
	return err
}

// MarkFullTextFailed records a terminal submission or parse failure.
func (s *Store) MarkFullTextFailed(ctx context.Context, itemID int, code, message *string) error {
	_, err := s.pool.Exec(ctx, `
      UPDATE "itemFullText"
      SET state='failed', "errCode"=$2, "errMsg"=$3, "dateModified"=$4
      WHERE "itemID"=$1`, itemID, code, message, nowUTC())
	return err
}

// MarkFullTextProgress updates transient MinerU progress.
func (s *Store) MarkFullTextProgress(
	ctx context.Context,
	itemID int,
	state string,
	extractedPages, totalPages *int,
) error {
	_, err := s.pool.Exec(ctx, `
      UPDATE "itemFullText"
      SET state=$2, "extractedPages"=$3, "totalPages"=$4, "dateModified"=$5
      WHERE "itemID"=$1`, itemID, state, extractedPages, totalPages, nowUTC())
	return err
}

// MarkFullTextDone persists extracted assets and finishes the row.
func (s *Store) MarkFullTextDone(
	ctx context.Context,
	itemID int,
	markdownPath, assetDir, completedAt string,
) error {
	_, err := s.pool.Exec(ctx, `
      UPDATE "itemFullText"
      SET state='done', "markdownPath"=$2, "assetDir"=$3,
          "extractedPages"=NULL, "totalPages"=NULL,
          "errCode"=NULL, "errMsg"=NULL, "completedAt"=$4,
          "dateModified"=$5
      WHERE "itemID"=$1`, itemID, markdownPath, assetDir, completedAt, nowUTC())
	return err
}

// TouchFullTextSubmittedAt resets the stale-submission clock during recovery.
func (s *Store) TouchFullTextSubmittedAt(ctx context.Context, itemID int, submittedAt string) error {
	_, err := s.pool.Exec(ctx, `
      UPDATE "itemFullText"
      SET "submittedAt"=$2, "dateModified"=$3
      WHERE "itemID"=$1`, itemID, submittedAt, nowUTC())
	return err
}

// IndexFullTextRow builds the simple-dictionary tsvector mirror.
func (s *Store) IndexFullTextRow(ctx context.Context, itemID int, plainText, indexedAt string) error {
	_, err := s.pool.Exec(ctx, `
      UPDATE "itemFullText"
      SET "plainText"=$2, tsv=to_tsvector('simple', $2), "indexedAt"=$3
      WHERE "itemID"=$1`, itemID, plainText, indexedAt)
	return err
}

// DeleteFullTextRow removes one row; a missing row is not an error.
func (s *Store) DeleteFullTextRow(ctx context.Context, itemID int) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM "itemFullText" WHERE "itemID"=$1`, itemID)
	return err
}

// ListFullTextRowsByState returns rows in the same order as the Node repo.
func (s *Store) ListFullTextRowsByState(ctx context.Context, states ...string) ([]FullTextRow, error) {
	if len(states) == 0 {
		return []FullTextRow{}, nil
	}
	p := &queryParams{}
	placeholders := make([]string, len(states))
	for i, state := range states {
		placeholders[i] = p.add(state)
	}
	order := `ORDER BY f."dateModified" DESC`
	if len(states) == 1 && states[0] == "failed" {
		order = `ORDER BY f."dateModified" ASC`
	}
	q := `
      SELECT f."itemID", f.state, f."mineruBatchId", f."modelVersion", f."extractedPages",
             f."totalPages", f."markdownPath", f."assetDir", f."errCode", f."errMsg",
             f."submittedAt", f."completedAt", f."dateModified", f."plainText",
             f.tsv::text, f."indexedAt", i.key
      FROM "itemFullText" f
      JOIN items i ON i."itemID"=f."itemID"
      WHERE f.state IN (` + strings.Join(placeholders, ",") + `)
      ` + order
	rows, err := s.pool.Query(ctx, q, p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []FullTextRow{}
	for rows.Next() {
		var row FullTextRow
		if err := rows.Scan(
			&row.ItemID, &row.State, &row.MineruBatchID, &row.ModelVersion,
			&row.ExtractedPages, &row.TotalPages, &row.MarkdownPath, &row.AssetDir,
			&row.ErrCode, &row.ErrMsg, &row.SubmittedAt, &row.CompletedAt,
			&row.DateModified, &row.PlainText, &row.TSV, &row.IndexedAt, &row.ItemKey,
		); err != nil {
			return nil, err
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

// FindPDFPathByParent matches Attachment.listByParent() followed by the
// Node full-text service's first contentType containing "pdf".
func (s *Store) FindPDFPathByParent(ctx context.Context, parentItemID int) (string, error) {
	const q = `
    SELECT path
    FROM "itemAttachments"
    WHERE "parentItemID"=$1
      AND path IS NOT NULL
      AND lower(COALESCE("contentType", '')) LIKE '%pdf%'
    ORDER BY "itemID"
    LIMIT 1`
	var objectPath string
	err := s.pool.QueryRow(ctx, q, parentItemID).Scan(&objectPath)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	return objectPath, nil
}

type fullTextScanner interface {
	Scan(dest ...any) error
}

func scanFullTextRow(row fullTextScanner, withKey bool) (*FullTextRow, error) {
	var result FullTextRow
	dest := []any{
		&result.ItemID, &result.State, &result.MineruBatchID, &result.ModelVersion,
		&result.ExtractedPages, &result.TotalPages, &result.MarkdownPath, &result.AssetDir,
		&result.ErrCode, &result.ErrMsg, &result.SubmittedAt, &result.CompletedAt,
		&result.DateModified, &result.PlainText, &result.TSV, &result.IndexedAt,
	}
	if withKey {
		dest = append(dest, &result.ItemKey)
	}
	err := row.Scan(dest...)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &result, nil
}
