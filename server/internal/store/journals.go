package store

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
)

// BasketJournals is the frozen AIS Senior Scholars' Basket list.
//
// This mirrors src/services/journalWhitelist.js and must stay in sync. Order
// matters: listJournals() returns buckets in this order plus UNFILED last.
var BasketJournals = []string{
	"MIS Quarterly",
	"Information Systems Research",
	"Journal of Management Information Systems",
	"Journal of the Association for Information Systems",
	"European Journal of Information Systems",
	"Information Systems Journal",
	"Information and Organization",
	"Decision Support Systems",
	"Journal of Information Technology",
	"The Journal of Strategic Information Systems",
	"Information & Management",
}

// Unfiled is the virtual bucket for top-level items outside the basket.
const Unfiled = "待归档"

// JournalBucket is one row of the /journals response.
type JournalBucket struct {
	Name      string `json:"name"`
	ItemCount int    `json:"itemCount"`
}

// fieldIDByName resolves a field name to its ID, mirroring fieldIdByName().
func (s *Store) fieldIDByName(ctx context.Context, name string) (int, error) {
	var id int
	err := s.pool.QueryRow(ctx, `SELECT "fieldID" FROM fields WHERE "fieldName" = $1`, name).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, nil
	}
	return id, err
}

// ListJournals reproduces itemRepo.listJournals() exactly.
//
// The SQL is copied verbatim from the Node implementation: one statement
// computes every basket bucket plus the virtual UNFILED bucket while
// preserving whitelist order.
func (s *Store) ListJournals(ctx context.Context) ([]JournalBucket, error) {
	jfid, err := s.fieldIDByName(ctx, "publicationTitle")
	if err != nil {
		return nil, err
	}
	if jfid == 0 {
		return []JournalBucket{}, nil
	}

	const q = `
    WITH targets AS (
      SELECT name, ord
      FROM unnest($2::text[]) WITH ORDINALITY AS target(name, ord)
    ), counts AS (
      SELECT t.name, t.ord, COUNT(i."itemID")::int AS "itemCount"
      FROM targets t
      LEFT JOIN "itemDataValues" v ON v.value = t.name
      LEFT JOIN "itemData" d
        ON d."valueID" = v."valueID" AND d."fieldID" = $1
      LEFT JOIN items i
        ON i."itemID" = d."itemID"
       AND i.deleted = 0
       AND i."parentItemID" IS NULL
      GROUP BY t.name, t.ord
    ), unfiled AS (
      SELECT COUNT(*)::int AS "itemCount"
      FROM items i
      WHERE i.deleted = 0
        AND i."parentItemID" IS NULL
        AND NOT EXISTS (
          SELECT 1
          FROM "itemData" d
          JOIN "itemDataValues" v ON v."valueID" = d."valueID"
          WHERE d."itemID" = i."itemID"
            AND d."fieldID" = $1
            AND v.value = ANY($2::text[])
        )
    )
    SELECT name, "itemCount"
    FROM (
      SELECT name, "itemCount", ord FROM counts
      UNION ALL
      SELECT $3::text, "itemCount", 2147483647::bigint FROM unfiled
    ) buckets
    ORDER BY ord`

	rows, err := s.pool.Query(ctx, q, jfid, BasketJournals, Unfiled)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]JournalBucket, 0, len(BasketJournals)+1)
	for rows.Next() {
		var b JournalBucket
		if err := rows.Scan(&b.Name, &b.ItemCount); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}
