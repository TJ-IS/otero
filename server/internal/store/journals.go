package store

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
)

// Unfiled is the virtual bucket for maintenance.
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

// ListJournals preserves the edition's order, including zero-count journals.
func (s *Store) ListJournals(ctx context.Context) ([]JournalBucket, error) {
	scope := CurrentScope(ctx)
	p := &queryParams{}
	rows, err := s.pool.Query(ctx, `SELECT coalesce(i.journal_id,0),count(*)::int FROM items i WHERE `+visiblePredicate(ctx, p)+` GROUP BY i.journal_id`, p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	counts := map[int]int{}
	total := 0
	for rows.Next() {
		var id, count int
		if err := rows.Scan(&id, &count); err != nil {
			return nil, err
		}
		counts[id] = count
		total += count
	}
	out := make([]JournalBucket, 0, len(scope.Journals)+1)
	for _, j := range scope.Journals {
		out = append(out, JournalBucket{Name: j.Name, ItemCount: counts[j.ID]})
		total -= counts[j.ID]
	}
	if scope.Maintenance() {
		out = append(out, JournalBucket{Name: Unfiled, ItemCount: total})
	}
	return out, rows.Err()
}
