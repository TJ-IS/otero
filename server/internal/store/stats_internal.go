package store

import (
	"context"
	"fmt"
	"sort"
	"strings"
)

// YearCount is one point in the publication-year histogram.
type YearCount struct {
	Year  int `json:"year"`
	Count int `json:"count"`
}

// JournalYears is one row of /api/stats/journals.
type JournalYears struct {
	Name         string      `json:"name"`
	ItemCount    int         `json:"itemCount"`
	WithPDF      int         `json:"withPdf"`
	WithFullText int         `json:"withFullText"`
	Years        []YearCount `json:"years"`
}

// IngestionActivity is one hour bucket of /api/stats/ingestion.
type IngestionActivity struct {
	Hour      string `json:"hour"`
	Submitted int    `json:"submitted"`
	Completed int    `json:"completed"`
}

func (s *Store) GetPublicationYearHistogram(ctx context.Context) (*Timeline, error) {
	p := &queryParams{}
	return s.timeline(ctx, visiblePredicate(ctx, p), p)
}

// GetJournalBreakdown ports getJournalBreakdown().
func (s *Store) GetJournalBreakdown(ctx context.Context) ([]JournalYears, error) {
	scope := CurrentScope(ctx)
	p := &queryParams{}
	sql := strings.NewReplacer("/*visible*/", visiblePredicate(ctx, p), "/*pdf*/", pdfPredicate, "/*year*/", publicationYearSQL).Replace(journalYearsSQL)
	rows, err := s.pool.Query(ctx, sql, p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	names := scope.Names()
	if scope.Maintenance() {
		names = append(names, Unfiled)
	}
	out := make([]JournalYears, len(names))
	index := make(map[string]int, len(names))
	for i, name := range names {
		out[i] = JournalYears{Name: name, Years: []YearCount{}}
		index[name] = i
	}
	for rows.Next() {
		var title string
		var year, count, pdf, parsed int
		if err := rows.Scan(&title, &year, &count, &pdf, &parsed); err != nil {
			return nil, err
		}
		pos, ok := index[title]
		if !ok {
			pos, ok = index[Unfiled]
		}
		if !ok {
			continue
		}
		journal := &out[pos]
		journal.ItemCount += count
		journal.WithPDF += pdf
		journal.WithFullText += parsed
		if year <= 0 {
			continue
		}
		last := len(journal.Years) - 1
		if last >= 0 && journal.Years[last].Year == year {
			journal.Years[last].Count += count
		} else {
			journal.Years = append(journal.Years, YearCount{Year: year, Count: count})
		}
	}
	return out, rows.Err()
}

// GetFullTextStatusCounts counts documents visible in the selected journal scope.
func (s *Store) GetFullTextStatusCounts(ctx context.Context) (map[string]int, error) {
	p := &queryParams{}
	return s.queryFullTextCounts(ctx, `
		SELECT state, COUNT(*)::int FROM "itemFullText" JOIN items i USING("itemID")
		WHERE `+visiblePredicate(ctx, p)+` GROUP BY state`, p.values...)
}

func (s *Store) queryFullTextCounts(ctx context.Context, query string, args ...any) (map[string]int, error) {
	rows, err := s.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var state string
		var count int
		if err := rows.Scan(&state, &count); err != nil {
			return nil, err
		}
		out[state] = count
	}
	return out, rows.Err()
}

// GetIngestionActivity ports getIngestionActivity().
func (s *Store) GetIngestionActivity(ctx context.Context) ([]IngestionActivity, error) {
	submitted, err := s.hourlyCounts(ctx, "submittedAt")
	if err != nil {
		return nil, err
	}
	completed, err := s.hourlyCounts(ctx, "completedAt")
	if err != nil {
		return nil, err
	}
	byHour := map[string]*IngestionActivity{}
	for hour, n := range submitted {
		byHour[hour] = &IngestionActivity{Hour: hour, Submitted: n}
	}
	for hour, n := range completed {
		if row := byHour[hour]; row != nil {
			row.Completed = n
		} else {
			byHour[hour] = &IngestionActivity{Hour: hour, Completed: n}
		}
	}
	hours := make([]string, 0, len(byHour))
	for hour := range byHour {
		hours = append(hours, hour)
	}
	sort.Strings(hours)
	out := make([]IngestionActivity, 0, len(hours))
	for _, hour := range hours {
		out = append(out, *byHour[hour])
	}
	return out, nil
}

func (s *Store) hourlyCounts(ctx context.Context, column string) (map[string]int, error) {
	p := &queryParams{}
	rows, err := s.pool.Query(ctx, fmt.Sprintf(`
      SELECT substring("%s" from 1 for 13) || ':00' AS hour, COUNT(*)::int
      FROM "itemFullText" JOIN items i USING("itemID")
      WHERE %s AND "%s" IS NOT NULL AND length("%s") >= 13
      GROUP BY hour`, column, visiblePredicate(ctx, p), column, column), p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var hour string
		var n int
		if err := rows.Scan(&hour, &n); err != nil {
			return nil, err
		}
		out[hour] = n
	}
	return out, rows.Err()
}
