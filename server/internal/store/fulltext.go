package store

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
)

// FullTextRow is one itemFullText row plus the fields the API exposes.
type FullTextRow struct {
	ItemID         int     `json:"itemID"`
	State          string  `json:"state"`
	MineruBatchID  *string `json:"mineruBatchId"`
	ModelVersion   *string `json:"modelVersion"`
	ExtractedPages *int    `json:"extractedPages"`
	TotalPages     *int    `json:"totalPages"`
	MarkdownPath   *string `json:"markdownPath"`
	AssetDir       *string `json:"assetDir"`
	ErrCode        *string `json:"errCode"`
	ErrMsg         *string `json:"errMsg"`
	SubmittedAt    *string `json:"submittedAt"`
	CompletedAt    *string `json:"completedAt"`
	DateModified   *string `json:"dateModified"`
	PlainText      *string `json:"plainText"`
	TSV            *string `json:"tsv"`
	IndexedAt      *string `json:"indexedAt"`
	ItemKey        *string `json:"itemKey,omitempty"`
	Title          *string `json:"title,omitempty"`
}

// FullTextStatus returns only the fields required to decide how to read a document.
func (s *Store) FullTextStatus(ctx context.Context, key string) (*FullTextRow, error) {
	var row FullTextRow
	err := s.pool.QueryRow(ctx, `SELECT f.state,f."markdownPath",f."assetDir"
      FROM "itemFullText" f JOIN items i USING("itemID") WHERE i.key=$1`, key).Scan(&row.State, &row.MarkdownPath, &row.AssetDir)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

// GetFullTextRowByKey ports getFullTextRowByKey(): it joins items so the
// lookup is by the public item key rather than the internal ID.
func (s *Store) GetFullTextRowByKey(ctx context.Context, key string) (*FullTextRow, error) {
	return s.FullTextForReader(ctx, key, false)
}

func (s *Store) FullTextForReader(ctx context.Context, key string, compact bool) (*FullTextRow, error) {
	vector := "f.tsv::text"
	if compact {
		vector = "NULL::text"
	}
	q := `
    SELECT f."itemID", f.state, f."mineruBatchId", f."modelVersion", f."extractedPages",
           f."totalPages", f."markdownPath", f."assetDir", f."errCode", f."errMsg",
           f."submittedAt", f."completedAt", f."dateModified", f."plainText",
           ` + vector + `, f."indexedAt", i.key
    FROM "itemFullText" f
    JOIN items i ON i."itemID" = f."itemID"
    WHERE i.key = $1`

	var r FullTextRow
	err := s.pool.QueryRow(ctx, q, key).Scan(
		&r.ItemID, &r.State, &r.MineruBatchID, &r.ModelVersion, &r.ExtractedPages,
		&r.TotalPages, &r.MarkdownPath, &r.AssetDir, &r.ErrCode, &r.ErrMsg,
		&r.SubmittedAt, &r.CompletedAt, &r.DateModified, &r.PlainText, &r.TSV,
		&r.IndexedAt, &r.ItemKey)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &r, nil
}

// FullTextPage is the /api/fulltext/pending payload.
type FullTextPage struct {
	Items      []FullTextRow  `json:"items"`
	Total      int            `json:"total"`
	Page       int            `json:"page"`
	PageSize   int            `json:"pageSize"`
	TotalPages int            `json:"totalPages"`
	Counts     map[string]int `json:"counts"`
}

var fullTextStateGroups = map[string][]string{
	"active": {"submitting", "pending", "running", "converting"},
	"done":   {"done"},
	"failed": {"failed"},
}

// ListFullTextPaged ports fulltextRepo.listFullTextPaged().
func (s *Store) ListFullTextPaged(ctx context.Context, filter string, page, pageSize int, compact bool) (*FullTextPage, error) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = 50
	}
	if pageSize > 200 {
		pageSize = 200
	}
	// The task log spans all journals. Its status summary includes every
	// task, while the page total follows the selected state filter.
	counts, err := s.queryFullTextCounts(ctx, `SELECT state, COUNT(*)::int FROM "itemFullText" GROUP BY state`)
	if err != nil {
		return nil, err
	}
	states := fullTextStateGroups[filter]
	total := 0
	for state, count := range counts {
		if len(states) == 0 || slices.Contains(states, state) {
			total += count
		}
	}
	p := &queryParams{}
	where := ""
	if len(states) > 0 {
		ph := make([]string, len(states))
		for i, state := range states {
			ph[i] = p.add(state)
		}
		where = "WHERE f.state IN (" + strings.Join(ph, ",") + ")"
	}
	limit := p.add(pageSize)
	offset := p.add((page - 1) * pageSize)
	textColumns := `f."plainText",f.tsv::text`
	if compact {
		textColumns = "NULL::text,NULL::text"
	}
	q := `
      SELECT f."itemID", f.state, f."mineruBatchId", f."modelVersion", f."extractedPages",
             f."totalPages", f."markdownPath", f."assetDir", f."errCode", f."errMsg",
             f."submittedAt", f."completedAt", f."dateModified", ` + textColumns + `, f."indexedAt", i.key,
             (SELECT v.value FROM "itemData" d
                JOIN "itemDataValues" v ON v."valueID"=d."valueID"
                WHERE d."itemID"=i."itemID"
                  AND d."fieldID"=(SELECT "fieldID" FROM fields WHERE "fieldName"='title')) AS title
      FROM "itemFullText" f
      JOIN items i ON i."itemID"=f."itemID"
      ` + where + `
      ORDER BY f."dateModified" DESC, f."itemID" DESC
      LIMIT ` + limit + ` OFFSET ` + offset
	rows, err := s.pool.Query(ctx, q, p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []FullTextRow{}
	for rows.Next() {
		var r FullTextRow
		if err := rows.Scan(
			&r.ItemID, &r.State, &r.MineruBatchID, &r.ModelVersion, &r.ExtractedPages,
			&r.TotalPages, &r.MarkdownPath, &r.AssetDir, &r.ErrCode, &r.ErrMsg,
			&r.SubmittedAt, &r.CompletedAt, &r.DateModified, &r.PlainText, &r.TSV,
			&r.IndexedAt, &r.ItemKey, &r.Title); err != nil {
			return nil, err
		}
		items = append(items, r)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	totalPages := 1
	if total > 0 {
		totalPages = (total + pageSize - 1) / pageSize
	}
	return &FullTextPage{
		Items: items, Total: total, Page: page, PageSize: pageSize,
		TotalPages: totalPages, Counts: counts,
	}, nil
}

// FindPDF picks the same live attachment for previews, downloads and parsing.
// Passing an attachment key restricts the lookup to that attachment and its parent.
func (s *Store) FindPDF(ctx context.Context, parentID int, requestedKey string) (key, path string, err error) {
	query := `SELECT attachment.key, a.path ` + pdfAttachmentsSQL + `
    AND a."parentItemID"=$1 AND ($2='' OR attachment.key=$2)
    ORDER BY attachment."dateAdded", attachment."itemID" LIMIT 1`
	err = s.pool.QueryRow(ctx, query, parentID, requestedKey).Scan(&key, &path)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", nil
	}
	return key, path, err
}

// AttachmentPath returns the stored object path for an attachment key.
func (s *Store) AttachmentPath(ctx context.Context, key string) (string, string, string, error) {
	const q = `
    SELECT a.path, COALESCE(a."contentType", ''), COALESCE(a.md5,'')
    FROM "itemAttachments" a
    JOIN items i ON i."itemID" = a."itemID"
    WHERE i.key = $1 AND i.deleted = 0 AND btrim(a.path)<>''
    LIMIT 1`

	var p, ct, version string
	err := s.pool.QueryRow(ctx, q, key).Scan(&p, &ct, &version)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", "", nil
	}
	if err != nil {
		return "", "", "", err
	}
	return p, ct, version, nil
}
