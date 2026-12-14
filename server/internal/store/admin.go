package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// Admin role validation errors mirror the status-bearing errors in
// accountRepo.setAccountRole().
var (
	ErrInvalidRole            = errors.New("invalid role")
	ErrBootstrapAdminDemotion = errors.New("bootstrap admin cannot be demoted")
	ErrLastAdmin              = errors.New("cannot demote the last admin")
)

// DuplicateItem is one item returned by a DOI or title duplicate search.
type DuplicateItem struct {
	ItemID          int      `json:"itemID"`
	Key             string   `json:"key"`
	DateAdded       string   `json:"dateAdded"`
	DOI             string   `json:"doi,omitempty"`
	Title           string   `json:"title,omitempty"`
	SimilarityScore *float64 `json:"similarity_score,omitempty"`
}

// DuplicateAuthor is one row returned by the shared-author search.
type DuplicateAuthor struct {
	ItemID    int     `json:"itemID"`
	Key       string  `json:"key"`
	DateAdded string  `json:"dateAdded"`
	FirstName *string `json:"firstName"`
	LastName  *string `json:"lastName"`
}

// DuplicateDOISummary is the compact group shape used by checkDuplicates().
type DuplicateDOISummary struct {
	DOI        string   `json:"doi"`
	Count      string   `json:"count"`
	ItemKeys   []string `json:"item_keys"`
	DatesAdded []string `json:"dates_added"`
}

// DuplicateTitleSummary is the compact group shape used by checkDuplicates().
type DuplicateTitleSummary struct {
	NormalizedTitle string   `json:"normalized_title"`
	Count           string   `json:"count"`
	ItemKeys        []string `json:"item_keys"`
	OriginalTitles  []string `json:"original_titles"`
}

// DuplicateDOI is the detailed group shape used by getAllDuplicates().
type DuplicateDOI struct {
	DOI        string   `json:"doi"`
	Count      string   `json:"count"`
	ItemIDs    []int    `json:"item_ids"`
	ItemKeys   []string `json:"item_keys"`
	DatesAdded []string `json:"dates_added"`
}

// DuplicateTitle is the detailed title group shape used by getAllDuplicates().
type DuplicateTitle struct {
	NormalizedTitle string   `json:"normalized_title"`
	Count           string   `json:"count"`
	ItemIDs         []int    `json:"item_ids"`
	ItemKeys        []string `json:"item_keys"`
	OriginalTitles  []string `json:"original_titles"`
}

// DuplicateStatistics is checkDuplicates().statistics.
type DuplicateStatistics struct {
	TotalDuplicateDOIs int `json:"totalDuplicateDois"`
	TotalSimilarTitles int `json:"totalSimilarTitles"`
	TotalSharedAuthors int `json:"totalSharedAuthors"`
}

// DuplicateSearchResult keeps byTitle polymorphic, matching the legacy API:
// it is an array when listing all groups and an object when searching a title.
type DuplicateSearchResult struct {
	ByDOI      any                 `json:"byDoi"`
	ByTitle    any                 `json:"byTitle"`
	ByAuthor   []DuplicateAuthor   `json:"byAuthor"`
	Statistics DuplicateStatistics `json:"statistics"`
}

// DuplicateTitleSearch is the object form of byTitle.
type DuplicateTitleSearch struct {
	Exact []DuplicateItem `json:"exact"`
	Fuzzy []DuplicateItem `json:"fuzzy"`
}

// DuplicateReport is getAllDuplicates().
type DuplicateReport struct {
	DuplicateDOIs   []DuplicateDOI   `json:"duplicateDois"`
	DuplicateTitles []DuplicateTitle `json:"duplicateTitles"`
	Summary         struct {
		TotalDOIDuplicates   int `json:"totalDoiDuplicates"`
		TotalTitleDuplicates int `json:"totalTitleDuplicates"`
		AffectedItems        int `json:"affectedItems"`
	} `json:"summary"`
}

// CheckDuplicates ports checkDuplicates().
func (s *Store) CheckDuplicates(ctx context.Context, doi, title, author string, limit int) (DuplicateSearchResult, error) {
	if limit <= 0 {
		limit = 50
	}
	out := DuplicateSearchResult{
		ByDOI:    []DuplicateItem{},
		ByTitle:  []DuplicateTitleSummary{},
		ByAuthor: []DuplicateAuthor{},
	}

	var doiFieldID int
	err := s.pool.QueryRow(ctx, `SELECT "fieldID" FROM fields WHERE "fieldName"='DOI'`).Scan(&doiFieldID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return out, err
	}

	if doiFieldID != 0 {
		if doi != "" {
			rows := []DuplicateItem{}
			if err := queryJSON(ctx, s, &rows, `
          SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t."dateAdded" DESC), '[]'::json)
          FROM (
            SELECT DISTINCT i."itemID", i.key, i."dateAdded", idv.value AS doi
            FROM items i
            JOIN "itemData" id ON i."itemID" = id."itemID"
            JOIN "itemDataValues" idv ON id."valueID" = idv."valueID"
            WHERE id."fieldID" = $1 AND LOWER(idv.value) = LOWER($2)
            ORDER BY i."dateAdded" DESC
            LIMIT $3
          ) t`, doiFieldID, doi, limit); err != nil {
				return out, err
			}
			out.ByDOI = rows
		} else {
			rows := []DuplicateDOISummary{}
			if err := queryJSON(ctx, s, &rows, `
          SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t.count::int DESC), '[]'::json)
          FROM (
            SELECT idv.value AS doi, COUNT(*)::text AS count,
                   array_agg(i.key) AS item_keys,
                   array_agg(i."dateAdded") AS dates_added
            FROM items i
            JOIN "itemData" id ON i."itemID" = id."itemID"
            JOIN "itemDataValues" idv ON id."valueID" = idv."valueID"
            WHERE id."fieldID" = $1 AND i.deleted = 0
            GROUP BY idv.value
            HAVING COUNT(*) > 1
            ORDER BY COUNT(*) DESC
            LIMIT $2
          ) t`, doiFieldID, limit); err != nil {
				return out, err
			}
			out.ByDOI = rows
			out.Statistics.TotalDuplicateDOIs = len(rows)
		}
	}

	var titleFieldID int
	err = s.pool.QueryRow(ctx, `SELECT "fieldID" FROM fields WHERE "fieldName"='title'`).Scan(&titleFieldID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return out, err
	}
	if titleFieldID != 0 {
		if title != "" {
			exact := []DuplicateItem{}
			if err := queryJSON(ctx, s, &exact, `
          SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t."dateAdded" DESC), '[]'::json)
          FROM (
            SELECT i."itemID", i.key, i."dateAdded", idv.value AS title
            FROM items i
            JOIN "itemData" id ON i."itemID" = id."itemID"
            JOIN "itemDataValues" idv ON id."valueID" = idv."valueID"
            WHERE id."fieldID" = $1
              AND LOWER(TRIM(idv.value)) = LOWER(TRIM($2))
              AND i.deleted = 0
            ORDER BY i."dateAdded" DESC
            LIMIT $3
          ) t`, titleFieldID, title, limit); err != nil {
				return out, err
			}
			fuzzy := []DuplicateItem{}
			// pg_trgm is optional. The Node endpoint degrades to an empty fuzzy
			// list when the extension is unavailable, so do the same here.
			_ = queryJSON(ctx, s, &fuzzy, `
          SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t.similarity_score DESC), '[]'::json)
          FROM (
            SELECT i."itemID", i.key, i."dateAdded", idv.value AS title,
                   similarity(LOWER(idv.value), LOWER($2)) AS similarity_score
            FROM items i
            JOIN "itemData" id ON i."itemID" = id."itemID"
            JOIN "itemDataValues" idv ON id."valueID" = idv."valueID"
            WHERE id."fieldID" = $1
              AND LOWER(TRIM(idv.value)) != LOWER(TRIM($2))
              AND similarity(LOWER(idv.value), LOWER($2)) > 0.3
              AND i.deleted = 0
            ORDER BY similarity_score DESC
            LIMIT $3
          ) t`, titleFieldID, title, limit)
			out.ByTitle = DuplicateTitleSearch{Exact: exact, Fuzzy: fuzzy}
		} else {
			rows := []DuplicateTitleSummary{}
			if err := queryJSON(ctx, s, &rows, `
          SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t.count::int DESC), '[]'::json)
          FROM (
            SELECT LOWER(TRIM(idv.value)) AS normalized_title,
                   COUNT(*)::text AS count,
                   array_agg(i.key) AS item_keys,
                   array_agg(idv.value) AS original_titles
            FROM items i
            JOIN "itemData" id ON i."itemID" = id."itemID"
            JOIN "itemDataValues" idv ON id."valueID" = idv."valueID"
            WHERE id."fieldID" = $1 AND i.deleted = 0
            GROUP BY LOWER(TRIM(idv.value))
            HAVING COUNT(*) > 1
            ORDER BY COUNT(*) DESC
            LIMIT $2
          ) t`, titleFieldID, limit); err != nil {
				return out, err
			}
			out.ByTitle = rows
			out.Statistics.TotalSimilarTitles = len(rows)
		}
	}

	if author != "" {
		rows := []DuplicateAuthor{}
		if err := queryJSON(ctx, s, &rows, `
        SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t."dateAdded" DESC), '[]'::json)
        FROM (
          SELECT DISTINCT i."itemID", i.key, i."dateAdded",
                 c."firstName", c."lastName"
          FROM items i
          JOIN "itemCreators" ic ON i."itemID" = ic."itemID"
          JOIN creators c ON ic."creatorID" = c."creatorID"
          WHERE (LOWER(c."firstName") LIKE LOWER($1)
                 OR LOWER(c."lastName") LIKE LOWER($1))
            AND i.deleted = 0
          ORDER BY i."dateAdded" DESC
          LIMIT $2
        ) t`, "%"+author+"%", limit); err != nil {
			return out, err
		}
		out.ByAuthor = rows
	}
	return out, nil
}

// GetAllDuplicates ports getAllDuplicates().
func (s *Store) GetAllDuplicates(ctx context.Context) (DuplicateReport, error) {
	out := DuplicateReport{
		DuplicateDOIs:   []DuplicateDOI{},
		DuplicateTitles: []DuplicateTitle{},
	}
	var doiFieldID, titleFieldID int
	err := s.pool.QueryRow(ctx, `SELECT "fieldID" FROM fields WHERE "fieldName"='DOI'`).Scan(&doiFieldID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return out, err
	}
	err = s.pool.QueryRow(ctx, `SELECT "fieldID" FROM fields WHERE "fieldName"='title'`).Scan(&titleFieldID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return out, err
	}

	if doiFieldID != 0 {
		if err := queryJSON(ctx, s, &out.DuplicateDOIs, `
        SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t.count::int DESC), '[]'::json)
        FROM (
          SELECT idv.value AS doi, COUNT(*)::text AS count,
                 array_agg(i."itemID" ORDER BY i."dateAdded") AS item_ids,
                 array_agg(i.key ORDER BY i."dateAdded") AS item_keys,
                 array_agg(i."dateAdded" ORDER BY i."dateAdded") AS dates_added
          FROM items i
          JOIN "itemData" id ON i."itemID" = id."itemID"
          JOIN "itemDataValues" idv ON id."valueID" = idv."valueID"
          WHERE id."fieldID" = $1 AND i.deleted = 0
          GROUP BY idv.value
          HAVING COUNT(*) > 1
          ORDER BY COUNT(*) DESC
        ) t`, doiFieldID); err != nil {
			return out, err
		}
	}
	if titleFieldID != 0 {
		if err := queryJSON(ctx, s, &out.DuplicateTitles, `
        SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t.count::int DESC), '[]'::json)
        FROM (
          SELECT LOWER(TRIM(idv.value)) AS normalized_title,
                 COUNT(*)::text AS count,
                 array_agg(i."itemID" ORDER BY i."dateAdded") AS item_ids,
                 array_agg(i.key ORDER BY i."dateAdded") AS item_keys,
                 array_agg(idv.value) AS original_titles
          FROM items i
          JOIN "itemData" id ON i."itemID" = id."itemID"
          JOIN "itemDataValues" idv ON id."valueID" = idv."valueID"
          WHERE id."fieldID" = $1 AND i.deleted = 0
          GROUP BY LOWER(TRIM(idv.value))
          HAVING COUNT(*) > 1
          ORDER BY COUNT(*) DESC
        ) t`, titleFieldID); err != nil {
			return out, err
		}
	}
	out.Summary.TotalDOIDuplicates = len(out.DuplicateDOIs)
	out.Summary.TotalTitleDuplicates = len(out.DuplicateTitles)
	for _, group := range out.DuplicateDOIs {
		count, _ := strconv.Atoi(group.Count)
		out.Summary.AffectedItems += count
	}
	for _, group := range out.DuplicateTitles {
		count, _ := strconv.Atoi(group.Count)
		out.Summary.AffectedItems += count
	}
	return out, nil
}

func queryJSON(ctx context.Context, s *Store, dst any, sql string, args ...any) error {
	var raw []byte
	if err := s.pool.QueryRow(ctx, sql, args...).Scan(&raw); err != nil {
		return err
	}
	if len(raw) == 0 {
		return nil
	}
	return json.Unmarshal(raw, dst)
}

// ActivityLog mirrors one row of "activityLogs".
type ActivityLog struct {
	LogID      int64           `json:"logID"`
	CreatedAt  string          `json:"createdAt"`
	AccountID  *int            `json:"accountID"`
	Address    *string         `json:"address"`
	IP         *string         `json:"ip"`
	UserAgent  *string         `json:"userAgent"`
	Method     *string         `json:"method"`
	Path       *string         `json:"path"`
	Query      *string         `json:"query"`
	StatusCode *int            `json:"statusCode"`
	DurationMS *int            `json:"durationMs"`
	Action     string          `json:"action"`
	Meta       json.RawMessage `json:"meta"`
}

// ListActivityLogs ports listActivityLogs().
func (s *Store) ListActivityLogs(ctx context.Context, opts struct {
	Page, PageSize                  int
	Address, Action, Path, From, To string
}) ([]ActivityLog, int, error) {
	page, pageSize := normalizePage(opts.Page, opts.PageSize, 50)
	where := []string{}
	args := []any{}
	add := func(clause string, value any) {
		args = append(args, value)
		where = append(where, fmt.Sprintf(clause, len(args)))
	}
	if opts.Address != "" {
		add(`lower(COALESCE(address, '')) LIKE $%d`, "%"+strings.ToLower(opts.Address)+"%")
	}
	if opts.Action != "" {
		add(`action = $%d`, opts.Action)
	}
	if opts.Path != "" {
		add(`path LIKE $%d`, "%"+opts.Path+"%")
	}
	if opts.From != "" {
		add(`"createdAt" >= $%d`, opts.From)
	}
	if opts.To != "" {
		add(`"createdAt" <= $%d`, opts.To)
	}
	clause := ""
	if len(where) > 0 {
		clause = "WHERE " + strings.Join(where, " AND ")
	}
	var total int
	if err := s.pool.QueryRow(ctx, `SELECT COUNT(*)::int FROM "activityLogs" `+clause, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	offset := (page - 1) * pageSize
	args = append(args, pageSize, offset)
	rows, err := s.pool.Query(ctx, `
      SELECT "logID", "createdAt", "accountID", address, ip, "userAgent",
             method, path, query, "statusCode", "durationMs", action, meta
      FROM "activityLogs" `+clause+`
      ORDER BY "createdAt" DESC, "logID" DESC
      LIMIT $`+fmt.Sprint(len(args)-1)+` OFFSET $`+fmt.Sprint(len(args)), args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out := []ActivityLog{}
	for rows.Next() {
		var item ActivityLog
		var meta []byte
		if err := rows.Scan(
			&item.LogID, &item.CreatedAt, &item.AccountID, &item.Address, &item.IP,
			&item.UserAgent, &item.Method, &item.Path, &item.Query,
			&item.StatusCode, &item.DurationMS, &item.Action, &meta,
		); err != nil {
			return nil, 0, err
		}
		if meta != nil {
			item.Meta = json.RawMessage(meta)
		}
		out = append(out, item)
	}
	return out, total, rows.Err()
}

// ListAccounts ports listAccounts().
func (s *Store) ListAccounts(ctx context.Context, page, pageSize int, q string) ([]Account, int, error) {
	page, pageSize = normalizePage(page, pageSize, 50)
	where := ""
	args := []any{}
	if strings.TrimSpace(q) != "" {
		args = append(args, "%"+strings.ToLower(strings.TrimSpace(q))+"%")
		where = "WHERE lower(address) LIKE $1"
	}
	var total int
	if err := s.pool.QueryRow(ctx, `SELECT COUNT(*)::int FROM accounts `+where, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	offset := (page - 1) * pageSize
	args = append(args, pageSize, offset)
	rows, err := s.pool.Query(ctx, `
      SELECT "accountID", address, role, "createdAt", "lastLoginAt"
      FROM accounts `+where+`
      ORDER BY "createdAt" DESC, "accountID" DESC
      LIMIT $`+fmt.Sprint(len(args)-1)+` OFFSET $`+fmt.Sprint(len(args)), args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out := []Account{}
	for rows.Next() {
		var account Account
		if err := rows.Scan(
			&account.AccountID, &account.Address, &account.Role,
			&account.CreatedAt, &account.LastLoginAt,
		); err != nil {
			return nil, 0, err
		}
		account.CanEdit = account.Role == "admin"
		out = append(out, account)
	}
	return out, total, rows.Err()
}

// SetAccountRole ports setAccountRole(). bootstrap is supplied by the HTTP layer
// because it comes from OTERO_EDITOR_WHITELIST rather than the database.
func (s *Store) SetAccountRole(ctx context.Context, address, role string, bootstrap bool) (*Account, error) {
	if role != "user" && role != "admin" {
		return nil, ErrInvalidRole
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var account Account
	var createdAt, lastLoginAt *string
	err = tx.QueryRow(ctx, `
      SELECT "accountID", address, role, "createdAt", "lastLoginAt"
      FROM accounts WHERE lower(address) = lower($1) FOR UPDATE`, address).Scan(
		&account.AccountID, &account.Address, &account.Role, &createdAt, &lastLoginAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if account.Role == role {
		account.CreatedAt = createdAt
		account.LastLoginAt = lastLoginAt
		account.CanEdit = role == "admin"
		return &account, nil
	}
	if bootstrap && role != "admin" {
		return nil, ErrBootstrapAdminDemotion
	}
	if account.Role == "admin" && role != "admin" {
		var admins int
		if err := tx.QueryRow(ctx, `SELECT COUNT(*)::int FROM accounts WHERE role='admin'`).Scan(&admins); err != nil {
			return nil, err
		}
		if admins <= 1 {
			return nil, ErrLastAdmin
		}
	}
	err = tx.QueryRow(ctx, `
      UPDATE accounts SET role=$1 WHERE "accountID"=$2
      RETURNING "accountID", address, role, "createdAt", "lastLoginAt"`,
		role, account.AccountID).Scan(
		&account.AccountID, &account.Address, &account.Role, &createdAt, &lastLoginAt)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	account.CreatedAt = createdAt
	account.LastLoginAt = lastLoginAt
	account.CanEdit = account.Role == "admin"
	return &account, nil
}

func normalizePage(page, pageSize, defaultSize int) (int, int) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = defaultSize
	}
	if pageSize > 100 {
		pageSize = 100
	}
	return page, pageSize
}

// TrashItem is one soft-deleted root in GET /api/admin/trash.
type TrashItem struct {
	ID         int    `json:"id"`
	Key        string `json:"key"`
	ItemType   string `json:"itemType"`
	DateAdded  string `json:"dateAdded"`
	DeletedAt  string `json:"deletedAt"`
	Title      string `json:"title"`
	ChildCount int    `json:"childCount"`
}

// TrashPage is GET /api/admin/trash.
type TrashPage struct {
	Items      []TrashItem `json:"items"`
	Total      int         `json:"total"`
	ChildItems int         `json:"childItems"`
	Page       int         `json:"page"`
	PageSize   int         `json:"pageSize"`
	TotalPages int         `json:"totalPages"`
	Timestamp  string      `json:"timestamp"`
}

const trashEdgesCTE = `
  WITH RECURSIVE item_edges AS (
    SELECT "itemID" AS child, "parentItemID" AS parent
    FROM items WHERE "parentItemID" IS NOT NULL
    UNION
    SELECT "itemID", "parentItemID" FROM "itemAttachments" WHERE "parentItemID" IS NOT NULL
    UNION
    SELECT "itemID", "parentItemID" FROM "itemNotes" WHERE "parentItemID" IS NOT NULL
    UNION
    SELECT "itemID", "parentItemID" FROM "itemAnnotations" WHERE "parentItemID" IS NOT NULL
  ), roots AS (
    SELECT i."itemID", i.key, i."itemTypeID", i."dateAdded", i."dateModified"
    FROM items i
    WHERE i.deleted = 1
      AND NOT EXISTS (
        SELECT 1
        FROM item_edges edge
        JOIN items parent ON parent."itemID" = edge.parent
        WHERE edge.child = i."itemID" AND parent.deleted = 1
      )
  ), trash_tree AS (
    SELECT r."itemID", r."itemID" AS "rootItemID" FROM roots r
    UNION
    SELECT edge.child, tree."rootItemID"
    FROM item_edges edge
    JOIN trash_tree tree ON edge.parent = tree."itemID"
  )
`

// GetTrash ports getTrash().
func (s *Store) GetTrash(ctx context.Context, page, pageSize int) (TrashPage, error) {
	page, pageSize = normalizePage(page, pageSize, 50)
	offset := (page - 1) * pageSize
	var raw []byte
	var total, childItems int
	err := s.pool.QueryRow(ctx, trashEdgesCTE+`
    , page_rows AS (
      SELECT r."itemID" AS id, r.key, it."typeName" AS "itemType",
             r."dateAdded", r."dateModified" AS "deletedAt",
             COALESCE((
               SELECT v.value
               FROM "itemData" d
               JOIN fields f ON f."fieldID" = d."fieldID" AND f."fieldName" = 'title'
               JOIN "itemDataValues" v ON v."valueID" = d."valueID"
               WHERE d."itemID" = r."itemID"
               LIMIT 1
             ), '(无标题)') AS title,
             (SELECT COUNT(*)::int - 1 FROM trash_tree t WHERE t."rootItemID" = r."itemID") AS "childCount"
      FROM roots r
      JOIN "itemTypes" it ON it."itemTypeID" = r."itemTypeID"
      ORDER BY r."dateModified" DESC, r."itemID" DESC
      LIMIT $1 OFFSET $2
    )
    SELECT
      (SELECT COUNT(*)::int FROM roots),
      (SELECT GREATEST(COUNT(*)::int - (SELECT COUNT(*)::int FROM roots), 0) FROM trash_tree),
      COALESCE((
        SELECT json_agg(row_to_json(p) ORDER BY p."deletedAt" DESC, p.id DESC)
        FROM page_rows p
      ), '[]'::json)`, pageSize, offset).Scan(&total, &childItems, &raw)
	if err != nil {
		return TrashPage{}, err
	}
	items := []TrashItem{}
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &items); err != nil {
			return TrashPage{}, err
		}
	}
	totalPages := 1
	if total > 0 {
		totalPages = (total + pageSize - 1) / pageSize
	}
	return TrashPage{
		Items: items, Total: total, ChildItems: childItems, Page: page,
		PageSize: pageSize, TotalPages: totalPages, Timestamp: NodeTimestamp(),
	}, nil
}

// EmptyTrashResult is DELETE /api/admin/trash.
type EmptyTrashResult struct {
	RootItems      int    `json:"rootItems"`
	DeletedItems   int    `json:"deletedItems"`
	OrphanCreators int    `json:"orphanCreators"`
	OrphanValues   int    `json:"orphanValues"`
	Timestamp      string `json:"timestamp"`
}

// EmptyTrash ports emptyTrashWithClient().
func (s *Store) EmptyTrash(ctx context.Context) (EmptyTrashResult, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return EmptyTrashResult{}, err
	}
	defer tx.Rollback(ctx)

	var rootItems int
	var ids []int
	if err := tx.QueryRow(ctx, trashEdgesCTE+`
    SELECT
      (SELECT COUNT(*)::int FROM roots),
      COALESCE(array_agg("itemID"), ARRAY[]::integer[])
    FROM trash_tree`).Scan(&rootItems, &ids); err != nil {
		return EmptyTrashResult{}, err
	}
	out := EmptyTrashResult{RootItems: rootItems, Timestamp: NodeTimestamp()}
	if len(ids) == 0 {
		return out, tx.Commit(ctx)
	}

	for _, statement := range []string{
		`DELETE FROM "itemAttachments" WHERE "itemID" = ANY($1::integer[])`,
		`DELETE FROM "itemNotes" WHERE "itemID" = ANY($1::integer[])`,
		`DELETE FROM "itemAnnotations" WHERE "itemID" = ANY($1::integer[])`,
	} {
		if _, err := tx.Exec(ctx, statement, ids); err != nil {
			return EmptyTrashResult{}, err
		}
	}
	tag, err := tx.Exec(ctx, `DELETE FROM items WHERE "itemID" = ANY($1::integer[])`, ids)
	if err != nil {
		return EmptyTrashResult{}, err
	}
	out.DeletedItems = int(tag.RowsAffected())

	tag, err = tx.Exec(ctx, `
      DELETE FROM creators c
      WHERE NOT EXISTS (
        SELECT 1 FROM "itemCreators" ic WHERE ic."creatorID" = c."creatorID"
      )`)
	if err != nil {
		return EmptyTrashResult{}, err
	}
	out.OrphanCreators = int(tag.RowsAffected())
	tag, err = tx.Exec(ctx, `
      DELETE FROM "itemDataValues" v
      WHERE NOT EXISTS (
        SELECT 1 FROM "itemData" d WHERE d."valueID" = v."valueID"
      )`)
	if err != nil {
		return EmptyTrashResult{}, err
	}
	out.OrphanValues = int(tag.RowsAffected())
	return out, tx.Commit(ctx)
}

// NodeTimestamp formats a timestamp like new Date().toISOString().
func NodeTimestamp() string {
	return time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
}
