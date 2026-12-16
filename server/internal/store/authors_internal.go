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
func (s *Store) GetInternalAuthorDetail(ctx context.Context, creatorID int) (*AuthorDetail, error) {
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
	p := &queryParams{values: []any{creatorID}}
	where := []string{`ic."creatorID"=$1`, visiblePredicate(ctx, p)}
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
	return s.loadNodeCompatibleItem(ctx, `i."itemID" = $1`, itemID)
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

// JournalCore lists the most prolific authors in one journal.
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
func (s *Store) GetAuthorAnalytics(ctx context.Context, topN, coreN int) (*AuthorAnalytics, error) {
	p := &queryParams{}
	itemSQL := visiblePredicate(ctx, p)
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

	// Rank authors once for all journals, including empty journals in the response.
	coreRows, err := s.pool.Query(ctx, fmt.Sprintf(`WITH ranked AS (
      SELECT i.journal_id,c."creatorID",coalesce(c."firstName",''),coalesce(c."lastName",''),c."fieldMode",count(*)::int,
        row_number() OVER (PARTITION BY i.journal_id ORDER BY count(*) DESC,c."lastName",c."creatorID") AS rank
      FROM "itemCreators" ic JOIN creators c USING("creatorID") JOIN items i USING("itemID")
      WHERE %s AND ic."creatorTypeID"=%s GROUP BY i.journal_id,c."creatorID"
    ) SELECT * FROM ranked WHERE rank<=%s AND journal_id IS NOT NULL ORDER BY journal_id,rank`, itemSQL, p.add(authorTypeID), p.add(coreN)), p.values...)
	if err != nil {
		return nil, err
	}
	defer coreRows.Close()
	cores := map[int][]AuthorTop{}
	for coreRows.Next() {
		var id, mode, papers, journal, rank int
		var first, last string
		if err := coreRows.Scan(&journal, &id, &first, &last, &mode, &papers, &rank); err != nil {
			return nil, err
		}
		cores[journal] = append(cores[journal], AuthorTop{ID: id, Name: creatorDisplayName(first, last, mode), PaperCount: papers})
	}
	for _, j := range CurrentScope(ctx).Journals {
		out.JournalCores = append(out.JournalCores, JournalCore{Journal: j.Name, Authors: append([]AuthorTop{}, cores[j.ID]...)})
	}
	return out, coreRows.Err()
}
