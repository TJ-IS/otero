package store

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/sync/errgroup"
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

// Load the legacy full author bibliography in one round trip, preserving ID order for date ties.
func (s *Store) AuthorRecords(ctx context.Context, ids []int) ([]ItemJSON, error) {
	items := make([]ItemJSON, 0, len(ids))
	if len(ids) == 0 {
		return items, nil
	}
	p := &queryParams{values: []any{ids}}
	rows, err := s.pool.Query(ctx, `SELECT i.*, it."typeName" AS "itemTypeName",
  coalesce(fields_agg.fields,'{}'::json) AS fields,coalesce(creators_agg.creators,'[]'::json) AS creators
  FROM unnest($1::int[]) WITH ORDINALITY AS requested(id,ord) JOIN items i ON i."itemID"=requested.id `+hydrateJoins+`
  WHERE `+visiblePredicate(ctx, p)+` ORDER BY requested.ord`, p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		item, _, err := scanItemRow(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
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

// Run independent analytics queries together when the store is backed by the
// connection pool. Transaction-backed stores keep the serial behavior because
// pgx transactions cannot execute queries concurrently.
func (s *Store) runAnalyticsQueries(ctx context.Context, jobs ...func(context.Context) error) error {
	if _, ok := s.pool.(*pgxpool.Pool); !ok {
		for _, job := range jobs {
			if err := job(ctx); err != nil {
				return err
			}
		}
		return nil
	}

	group, queryCtx := errgroup.WithContext(ctx)
	for _, job := range jobs {
		job := job
		group.Go(func() error { return job(queryCtx) })
	}
	return group.Wait()
}

// GetAuthorAnalytics ports getAuthorAnalytics().
func (s *Store) GetAuthorAnalytics(ctx context.Context, topN, coreN int) (*AuthorAnalytics, error) {
	p := &queryParams{}
	itemSQL := visiblePredicate(ctx, p)
	out := &AuthorAnalytics{
		TopAuthors: []AuthorTop{}, CreatorTypes: []CreatorTypeCount{},
		PapersPerAuthor: emptyBuckets(paperBuckets, func(id, label string) AuthorBucket {
			return AuthorBucket{ID: id, Label: label}
		}),
		CollabSize: emptyBuckets(collabBuckets, func(id, label string) AuthorBucket {
			return AuthorBucket{ID: id, Label: label}
		}),
		JournalCores: []JournalCore{},
	}

	creatorTypes := make([]CreatorTypeCount, 0)
	authorTypeID := 0
	if err := s.runAnalyticsQueries(ctx,
		func(ctx context.Context) error {
			rows, err := s.pool.Query(ctx, fmt.Sprintf(`
      SELECT ct."creatorType", COUNT(*)::int
      FROM "itemCreators" ic
      JOIN "creatorTypes" ct ON ct."creatorTypeID"=ic."creatorTypeID"
      JOIN items i ON i."itemID"=ic."itemID"
      WHERE %s
			GROUP BY ct."creatorType"
			ORDER BY count DESC`, itemSQL), p.values...)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var row CreatorTypeCount
				if err := rows.Scan(&row.Type, &row.Count); err != nil {
					return err
				}
				creatorTypes = append(creatorTypes, row)
			}
			return rows.Err()
		},
		func(ctx context.Context) error {
			err := s.pool.QueryRow(ctx,
				`SELECT "creatorTypeID" FROM "creatorTypes" WHERE "creatorType"='author'`).Scan(&authorTypeID)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil
			}
			return err
		},
	); err != nil {
		return nil, err
	}
	out.CreatorTypes = creatorTypes
	if authorTypeID == 0 {
		return out, nil
	}

	// Only transfer the ranked authors and a histogram of paper counts.
	authorSQL := fmt.Sprintf(`WITH papers AS MATERIALIZED (
	 SELECT ic."creatorID", count(*)::int AS n FROM "itemCreators" ic JOIN items i USING("itemID")
	 WHERE ic."creatorTypeID"=$%d AND %s GROUP BY ic."creatorID"
	 ), top_authors AS (
	 SELECT c."creatorID", coalesce(c."firstName",'') first_name,coalesce(c."lastName",'') last_name,c."fieldMode",n
	 FROM papers JOIN creators c USING("creatorID") ORDER BY n DESC,c."lastName",c."creatorID" LIMIT $%d
	 ) SELECT *,0::int FROM top_authors UNION ALL SELECT 0,'','',0,n,count(*)::int FROM papers GROUP BY n`, len(p.values)+1, itemSQL, len(p.values)+2)
	sizeSQL := fmt.Sprintf(`
	  SELECT authors, COUNT(*)::int
	  FROM (
		SELECT ic."itemID", COUNT(DISTINCT ic."creatorID")::int AS authors
		FROM "itemCreators" ic
		JOIN items i ON i."itemID"=ic."itemID"
		WHERE ic."creatorTypeID"=$%d AND %s
		GROUP BY ic."itemID"
	  ) t
	  GROUP BY authors
	  ORDER BY authors`, len(p.values)+1, itemSQL)
	coreSQL := fmt.Sprintf(`WITH ranked AS (
	  SELECT i.journal_id,c."creatorID",coalesce(c."firstName",''),coalesce(c."lastName",''),c."fieldMode",count(*)::int,
		row_number() OVER (PARTITION BY i.journal_id ORDER BY count(*) DESC,c."lastName",c."creatorID") AS rank
	  FROM "itemCreators" ic JOIN creators c USING("creatorID") JOIN items i USING("itemID")
	  WHERE %s AND ic."creatorTypeID"=$%d GROUP BY i.journal_id,c."creatorID"
	) SELECT * FROM ranked WHERE rank<=$%d AND journal_id IS NOT NULL ORDER BY journal_id,rank`, itemSQL, len(p.values)+1, len(p.values)+2)
	queryArgs := func(extra ...any) []any {
		args := make([]any, 0, len(p.values)+len(extra))
		args = append(args, p.values...)
		return append(args, extra...)
	}
	if err := s.runAnalyticsQueries(ctx,
		func(ctx context.Context) error {
			rows, err := s.pool.Query(ctx, authorSQL, queryArgs(authorTypeID, topN)...)
			if err != nil {
				return err
			}
			defer rows.Close()
			paperCounts := map[string]int{}
			for rows.Next() {
				var id, mode, papers, count int
				var first, last string
				if err := rows.Scan(&id, &first, &last, &mode, &papers, &count); err != nil {
					return err
				}
				if count > 0 {
					out.AuthorTotal += count
					paperCounts[bucketID(paperBuckets, papers)] += count
					continue
				}
				out.TopAuthors = append(out.TopAuthors, AuthorTop{ID: id, Name: creatorDisplayName(first, last, mode), PaperCount: papers})
			}
			if err := rows.Err(); err != nil {
				return err
			}
			for i := range out.PapersPerAuthor {
				out.PapersPerAuthor[i].Count = paperCounts[out.PapersPerAuthor[i].ID]
			}
			return nil
		},
		func(ctx context.Context) error {
			rows, err := s.pool.Query(ctx, sizeSQL, queryArgs(authorTypeID)...)
			if err != nil {
				return err
			}
			defer rows.Close()
			collabCounts := map[string]int{}
			for rows.Next() {
				var size, papers int
				if err := rows.Scan(&size, &papers); err != nil {
					return err
				}
				if id := bucketID(collabBuckets, size); id != "" {
					collabCounts[id] += papers
				}
			}
			if err := rows.Err(); err != nil {
				return err
			}
			for i := range out.CollabSize {
				out.CollabSize[i].Count = collabCounts[out.CollabSize[i].ID]
			}
			return nil
		},
		func(ctx context.Context) error {
			rows, err := s.pool.Query(ctx, coreSQL, queryArgs(authorTypeID, coreN)...)
			if err != nil {
				return err
			}
			defer rows.Close()
			cores := map[int][]AuthorTop{}
			for rows.Next() {
				var id, mode, papers, journal, rank int
				var first, last string
				if err := rows.Scan(&journal, &id, &first, &last, &mode, &papers, &rank); err != nil {
					return err
				}
				cores[journal] = append(cores[journal], AuthorTop{ID: id, Name: creatorDisplayName(first, last, mode), PaperCount: papers})
			}
			if err := rows.Err(); err != nil {
				return err
			}
			for _, j := range CurrentScope(ctx).Journals {
				out.JournalCores = append(out.JournalCores, JournalCore{Journal: j.Name, Authors: append([]AuthorTop{}, cores[j.ID]...)})
			}
			return nil
		},
	); err != nil {
		return nil, err
	}
	return out, nil
}
