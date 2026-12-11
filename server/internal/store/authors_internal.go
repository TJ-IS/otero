package store

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
)

// AuthorDetail is the internal /api/authors/:id payload before items are
// hydrated.
type AuthorDetail struct {
	ID      int
	Name    string
	ItemIDs []int
}

// GetInternalAuthorDetail ports getAuthorDetail().
func (s *Store) GetInternalAuthorDetail(ctx context.Context, creatorID int, publicScope bool) (*AuthorDetail, error) {
	var first, last string
	var mode int
	err := s.pool.QueryRow(ctx,
		`SELECT COALESCE("firstName",''), COALESCE("lastName",''), "fieldMode" FROM creators WHERE "creatorID"=$1`,
		creatorID).Scan(&first, &last, &mode)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}
	p := &queryParams{}
	where := []string{"ic.\"creatorID\" = $1", "i.deleted = 0", `i."parentItemID" IS NULL`}
	p.add(creatorID)
	if publicScope {
		if ids.PublicationTitle == 0 {
			return &AuthorDetail{ID: creatorID, Name: creatorDisplayName(first, last, mode)}, nil
		}
		jp := p.add(ids.PublicationTitle)
		ph := make([]string, len(BasketJournals))
		for i, name := range BasketJournals {
			ph[i] = p.add(name)
		}
		where = append(where, fmt.Sprintf(`EXISTS (
          SELECT 1 FROM "itemData" d JOIN "itemDataValues" v ON v."valueID"=d."valueID"
          WHERE d."itemID"=i."itemID" AND d."fieldID"=%s AND v.value IN (%s)
        )`, jp, strings.Join(ph, ",")))
		if ids.JournalArticle != 0 {
			if ids.DOI == 0 {
				where = append(where, fmt.Sprintf(`i."itemTypeID" <> %s`, p.add(ids.JournalArticle)))
			} else {
				tp, dp := p.add(ids.JournalArticle), p.add(ids.DOI)
				where = append(where, fmt.Sprintf(`(
                  i."itemTypeID" <> %s OR EXISTS (
                    SELECT 1 FROM "itemData" doi_d
                    JOIN "itemDataValues" doi_v ON doi_v."valueID"=doi_d."valueID"
                    WHERE doi_d."itemID"=i."itemID" AND doi_d."fieldID"=%s
                      AND BTRIM(doi_v.value) <> ''
                  )
                )`, tp, dp))
			}
		}
	}
	rows, err := s.pool.Query(ctx, fmt.Sprintf(`
      SELECT DISTINCT i."itemID"
      FROM "itemCreators" ic
      JOIN items i ON i."itemID"=ic."itemID"
      WHERE %s`, strings.Join(where, " AND ")), p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := &AuthorDetail{ID: creatorID, Name: creatorDisplayName(first, last, mode), ItemIDs: []int{}}
	for rows.Next() {
		var itemID int
		if err := rows.Scan(&itemID); err != nil {
			return nil, err
		}
		out.ItemIDs = append(out.ItemIDs, itemID)
	}
	return out, rows.Err()
}

// GetInternalItemByID loads an item regardless of visibility.
func (s *Store) GetInternalItemByID(ctx context.Context, itemID int) (*ItemJSON, error) {
	rows, err := s.pool.Query(ctx, itemSelect+` WHERE i."itemID" = $1`, itemID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		if err := rows.Err(); err != nil {
			return nil, err
		}
		return nil, ErrNotFound
	}
	item, _, err := scanItemRow(rows)
	if err != nil {
		return nil, err
	}
	return &item, nil
}

// AuthorBucket is one histogram bucket in author analytics.
type AuthorBucket struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Count int    `json:"count"`
}

// AuthorTop is one top-author row.
type AuthorTop struct {
	ID         int    `json:"id"`
	Name       string `json:"name"`
	PaperCount int    `json:"paperCount"`
}

// CreatorTypeCount is one entry of the creator-type mix.
type CreatorTypeCount struct {
	Type  string `json:"type"`
	Count int    `json:"count"`
}

// JournalCore lists the most prolific authors in one Basket journal.
type JournalCore struct {
	Journal string      `json:"journal"`
	Authors []AuthorTop `json:"authors"`
}

// AuthorAnalytics is /api/authors/analytics.
type AuthorAnalytics struct {
	AuthorTotal     int                `json:"authorTotal"`
	TopAuthors      []AuthorTop        `json:"topAuthors"`
	CreatorTypes    []CreatorTypeCount `json:"creatorTypes"`
	PapersPerAuthor []AuthorBucket     `json:"papersPerAuthor"`
	CollabSize      []AuthorBucket     `json:"collabSize"`
	JournalCores    []JournalCore      `json:"journalCores"`
}

var paperBuckets = []struct {
	ID    string
	Label string
	Min   int
	Max   int
}{
	{"1", "1 篇", 1, 1},
	{"2-3", "2–3 篇", 2, 3},
	{"4-9", "4–9 篇", 4, 9},
	{"10-19", "10–19 篇", 10, 19},
	{"20+", "20+ 篇", 20, int(^uint(0) >> 1)},
}

var collabBuckets = []struct {
	ID    string
	Label string
	Min   int
	Max   int
}{
	{"1", "独著", 1, 1},
	{"2", "2 人", 2, 2},
	{"3-4", "3–4 人", 3, 4},
	{"5-8", "5–8 人", 5, 8},
	{"9+", "9+ 人", 9, int(^uint(0) >> 1)},
}

func emptyBuckets[T any](buckets []struct {
	ID    string
	Label string
	Min   int
	Max   int
}, makeBucket func(id, label string) T) []T {
	out := make([]T, 0, len(buckets))
	for _, b := range buckets {
		out = append(out, makeBucket(b.ID, b.Label))
	}
	return out
}

func bucketID(buckets []struct {
	ID    string
	Label string
	Min   int
	Max   int
}, value int) string {
	for _, b := range buckets {
		if value >= b.Min && value <= b.Max {
			return b.ID
		}
	}
	return ""
}

// GetAuthorAnalytics ports getAuthorAnalytics().
func (s *Store) GetAuthorAnalytics(ctx context.Context, topN, coreN int, publicScope bool) (*AuthorAnalytics, error) {
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}
	p := &queryParams{}
	where := []string{"i.deleted = 0", `i."parentItemID" IS NULL`}
	if publicScope {
		scope := s.basketScopeSQL(ids, p, "i")
		if scope != "" {
			where = append(where, scope)
		}
	}
	itemSQL := strings.Join(where, " AND ")
	out := &AuthorAnalytics{
		PapersPerAuthor: emptyBuckets(paperBuckets, func(id, label string) AuthorBucket {
			return AuthorBucket{ID: id, Label: label}
		}),
		CollabSize: emptyBuckets(collabBuckets, func(id, label string) AuthorBucket {
			return AuthorBucket{ID: id, Label: label}
		}),
		JournalCores: []JournalCore{},
	}

	rows, err := s.pool.Query(ctx, fmt.Sprintf(`
      SELECT ct."creatorType", COUNT(*)::int
      FROM "itemCreators" ic
      JOIN "creatorTypes" ct ON ct."creatorTypeID"=ic."creatorTypeID"
      JOIN items i ON i."itemID"=ic."itemID"
      WHERE %s
      GROUP BY ct."creatorType"
      ORDER BY count DESC`, itemSQL), p.values...)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var row CreatorTypeCount
		if err := rows.Scan(&row.Type, &row.Count); err != nil {
			rows.Close()
			return nil, err
		}
		out.CreatorTypes = append(out.CreatorTypes, row)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	authorTypeID := 0
	if err := s.pool.QueryRow(ctx,
		`SELECT "creatorTypeID" FROM "creatorTypes" WHERE "creatorType"='author'`).Scan(&authorTypeID); err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	if authorTypeID == 0 {
		return out, nil
	}

	authorRows, err := s.pool.Query(ctx, fmt.Sprintf(`
      SELECT c."creatorID", COALESCE(c."firstName",''), COALESCE(c."lastName",''),
             c."fieldMode", COUNT(*)::int
      FROM "itemCreators" ic
      JOIN creators c ON c."creatorID"=ic."creatorID"
      JOIN items i ON i."itemID"=ic."itemID"
      WHERE ic."creatorTypeID"=$%d AND %s
      GROUP BY c."creatorID"
      ORDER BY count DESC, c."lastName" ASC`, len(p.values)+1, itemSQL),
		append(p.values, authorTypeID)...)
	if err != nil {
		return nil, err
	}
	type authorRow struct {
		ID, Mode, Papers int
		First, Last      string
	}
	var authors []authorRow
	for authorRows.Next() {
		var row authorRow
		if err := authorRows.Scan(&row.ID, &row.First, &row.Last, &row.Mode, &row.Papers); err != nil {
			authorRows.Close()
			return nil, err
		}
		authors = append(authors, row)
	}
	if err := authorRows.Err(); err != nil {
		authorRows.Close()
		return nil, err
	}
	authorRows.Close()

	out.AuthorTotal = len(authors)
	out.TopAuthors = make([]AuthorTop, 0, min(topN, len(authors)))
	paperCounts := map[string]int{}
	for i, row := range authors {
		if i < topN {
			out.TopAuthors = append(out.TopAuthors, AuthorTop{
				ID: row.ID, Name: creatorDisplayName(row.First, row.Last, row.Mode), PaperCount: row.Papers,
			})
		}
		if id := bucketID(paperBuckets, row.Papers); id != "" {
			paperCounts[id]++
		}
	}
	for i := range out.PapersPerAuthor {
		out.PapersPerAuthor[i].Count = paperCounts[out.PapersPerAuthor[i].ID]
	}

	sizeRows, err := s.pool.Query(ctx, fmt.Sprintf(`
      SELECT authors, COUNT(*)::int
      FROM (
        SELECT ic."itemID", COUNT(DISTINCT ic."creatorID")::int AS authors
        FROM "itemCreators" ic
        JOIN items i ON i."itemID"=ic."itemID"
        WHERE ic."creatorTypeID"=$%d AND %s
        GROUP BY ic."itemID"
      ) t
      GROUP BY authors
      ORDER BY authors`, len(p.values)+1, itemSQL),
		append(p.values, authorTypeID)...)
	if err != nil {
		return nil, err
	}
	collabCounts := map[string]int{}
	for sizeRows.Next() {
		var size, papers int
		if err := sizeRows.Scan(&size, &papers); err != nil {
			sizeRows.Close()
			return nil, err
		}
		if id := bucketID(collabBuckets, size); id != "" {
			collabCounts[id] += papers
		}
	}
	if err := sizeRows.Err(); err != nil {
		sizeRows.Close()
		return nil, err
	}
	sizeRows.Close()
	for i := range out.CollabSize {
		out.CollabSize[i].Count = collabCounts[out.CollabSize[i].ID]
	}

	if ids.PublicationTitle == 0 {
		return out, nil
	}
	for _, journal := range BasketJournals {
		core := JournalCore{Journal: journal, Authors: []AuthorTop{}}
		rows, err := s.pool.Query(ctx, `
          SELECT c."creatorID", COALESCE(c."firstName",''), COALESCE(c."lastName",''),
                 c."fieldMode", COUNT(*)::int AS "paperCount"
          FROM "itemCreators" ic
          JOIN creators c ON c."creatorID"=ic."creatorID"
          JOIN items i ON i."itemID"=ic."itemID"
          JOIN "itemData" d ON d."itemID"=i."itemID" AND d."fieldID"=$1
          JOIN "itemDataValues" v ON v."valueID"=d."valueID"
          WHERE ic."creatorTypeID"=$2 AND v.value=$3
            AND i.deleted=0 AND i."parentItemID" IS NULL
          GROUP BY c."creatorID"
          ORDER BY "paperCount" DESC, c."lastName" ASC
          LIMIT $4`, ids.PublicationTitle, authorTypeID, journal, coreN)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var id, mode, papers int
			var first, last string
			if err := rows.Scan(&id, &first, &last, &mode, &papers); err != nil {
				rows.Close()
				return nil, err
			}
			core.Authors = append(core.Authors, AuthorTop{
				ID: id, Name: creatorDisplayName(first, last, mode), PaperCount: papers,
			})
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return nil, err
		}
		rows.Close()
		out.JournalCores = append(out.JournalCores, core)
	}
	return out, nil
}
