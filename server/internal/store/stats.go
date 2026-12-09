package store

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"time"
)

// FacetValue is one {value,count} pair.
type FacetValue struct {
	Value string `json:"value"`
	Count int    `json:"count"`
}

// Availability mirrors the availability object on /facets.
type Availability struct {
	WithDoi      int `json:"withDoi"`
	WithPdf      int `json:"withPdf"`
	WithMarkdown int `json:"withMarkdown"`
}

// YearValue is a year facet. The Node implementation emits the year as a JSON
// number, not a string, so it needs its own type.
type YearValue struct {
	Value int `json:"value"`
	Count int `json:"count"`
}

// Facets is the /facets payload.
type Facets struct {
	Journals     []FacetValue `json:"journals"`
	Years        []YearValue  `json:"years"`
	Types        []FacetValue `json:"types"`
	Availability Availability `json:"availability"`
}

// Overview is the /stats/overview payload.
type Overview struct {
	TotalItems   int `json:"totalItems"`
	TotalAuthors int `json:"totalAuthors"`
	WithDoi      int `json:"withDoi"`
	WithPdf      int `json:"withPdf"`
	WithMarkdown int `json:"withMarkdown"`
	JournalCount int `json:"journalCount"`
}

// TimelinePoint is one entry of /stats/timeline.
type TimelinePoint struct {
	Year  int `json:"year"`
	Count int `json:"count"`
}

var yearRe = regexp.MustCompile(`(1[5-9][0-9]{2}|20[0-9]{2})`)

// GetOpenFacets ports getOpenFacets().
func (s *Store) GetOpenFacets(ctx context.Context, f Filters) (*Facets, error) {
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}

	needle := f.Q
	p := &queryParams{}

	withPrefix := ""
	matchedFrom := "items i"
	if needle != "" {
		cte, join := buildOpenSearchHitsCte(needle, ids, p)
		withPrefix = cte + ","
		matchedFrom = "items i\n      " + join
	}

	// When searching, the caller drops q from the base predicate because the
	// hit-side CTE already constrains the candidate set.
	base := f
	base.Q = ""
	sql := buildOpenWhere(base, "", ids, p)

	query := fmt.Sprintf(`
    WITH %s
    matched AS MATERIALIZED (
      SELECT i."itemID", i."itemTypeID"
      FROM %s
      WHERE %s
    ),
    field_rows AS (
      SELECT COALESCE(json_agg(json_build_object('field', field, 'value', value, 'count', count)), '[]'::json) AS rows
      FROM (
        SELECT f."fieldName" AS field, v.value, COUNT(*)::int AS count
        FROM matched i
        JOIN "itemData" d ON d."itemID" = i."itemID"
        JOIN fields f ON f."fieldID" = d."fieldID" AND f."fieldName" IN ('publicationTitle', 'date')
        JOIN "itemDataValues" v ON v."valueID" = d."valueID"
        GROUP BY f."fieldName", v.value
      ) t
    ),
    type_rows AS (
      SELECT COALESCE(
        json_agg(json_build_object('value', value, 'count', count) ORDER BY count DESC, value ASC),
        '[]'::json
      ) AS rows
      FROM (
        SELECT it."typeName" AS value, COUNT(*)::int AS count
        FROM matched i
        JOIN "itemTypes" it ON it."itemTypeID" = i."itemTypeID"
        GROUP BY it."typeName"
      ) t
    ),
    availability AS (
      SELECT json_build_object(
        'withDoi', COUNT(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM "itemData" d JOIN fields f ON f."fieldID" = d."fieldID"
          WHERE d."itemID" = i."itemID" AND f."fieldName" = 'DOI'
        )),
        'withPdf', COUNT(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM "itemAttachments" a WHERE a."parentItemID" = i."itemID" AND a.path IS NOT NULL
            AND (lower(COALESCE(a."contentType", '')) LIKE '%%pdf%%' OR lower(a.path) LIKE '%%.pdf')
        )),
        'withMarkdown', COUNT(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM "itemFullText" ft WHERE ft."itemID" = i."itemID" AND ft.state = 'done'
        ))
      ) AS obj
      FROM matched i
    )
    SELECT field_rows.rows AS "fieldRows",
           type_rows.rows AS "typeRows",
           availability.obj AS availability
    FROM field_rows, type_rows, availability`, withPrefix, matchedFrom, sql)

	var fieldRowsRaw, typeRowsRaw, availRaw []byte
	err = s.pool.QueryRow(ctx, query, p.values...).Scan(&fieldRowsRaw, &typeRowsRaw, &availRaw)
	if err != nil {
		return nil, err
	}

	type fieldRow struct {
		Field string `json:"field"`
		Value string `json:"value"`
		Count int    `json:"count"`
	}
	var frows []fieldRow
	if err := json.Unmarshal(fieldRowsRaw, &frows); err != nil {
		return nil, err
	}

	var types []FacetValue
	if err := json.Unmarshal(typeRowsRaw, &types); err != nil {
		return nil, err
	}
	if types == nil {
		types = []FacetValue{}
	}

	var avail Availability
	if err := json.Unmarshal(availRaw, &avail); err != nil {
		return nil, err
	}

	// journals: keep whitelist order
	counts := map[string]int{}
	yearCounts := map[int]int{}
	maxYear := time.Now().Year() + 1
	for _, r := range frows {
		switch r.Field {
		case "publicationTitle":
			if _, ok := whitelistSet[r.Value]; ok {
				counts[r.Value] += r.Count
			}
		case "date":
			m := yearRe.FindString(r.Value)
			if m == "" {
				continue
			}
			y, _ := strconv.Atoi(m)
			if y < 1990 || y > maxYear {
				continue
			}
			yearCounts[y] += r.Count
		}
	}

	journals := make([]FacetValue, 0, len(BasketJournals))
	for _, name := range BasketJournals {
		if c, ok := counts[name]; ok {
			journals = append(journals, FacetValue{Value: name, Count: c})
		}
	}

	// years ascending
	years := make([]YearValue, 0, len(yearCounts))
	for y := 1990; y <= maxYear; y++ {
		if c, ok := yearCounts[y]; ok {
			years = append(years, YearValue{Value: y, Count: c})
		}
	}

	return &Facets{Journals: journals, Years: years, Types: types, Availability: avail}, nil
}

// GetOpenOverviewStats ports getOpenOverviewStats().
func (s *Store) GetOpenOverviewStats(ctx context.Context) (*Overview, error) {
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}
	p := &queryParams{}
	where := buildOpenWhere(Filters{}, "", ids, p)

	q := fmt.Sprintf(`
    WITH matched AS MATERIALIZED (
      SELECT i."itemID"
      FROM items i
      WHERE %s
    )
    SELECT
      COUNT(DISTINCT m."itemID")::int AS "totalItems",
      COUNT(DISTINCT ic."creatorID") FILTER (WHERE ct."creatorType" = 'author')::int AS "totalAuthors",
      COUNT(DISTINCT m."itemID") FILTER (WHERE doi_d."itemID" IS NOT NULL)::int AS "withDoi",
      COUNT(DISTINCT m."itemID") FILTER (WHERE pdf."parentItemID" IS NOT NULL)::int AS "withPdf",
      COUNT(DISTINCT m."itemID") FILTER (WHERE ft."itemID" IS NOT NULL)::int AS "withMarkdown"
    FROM matched m
    LEFT JOIN "itemCreators" ic ON ic."itemID" = m."itemID"
    LEFT JOIN "creatorTypes" ct ON ct."creatorTypeID" = ic."creatorTypeID"
    LEFT JOIN "itemData" doi_d ON doi_d."itemID" = m."itemID"
      AND doi_d."fieldID" = (SELECT "fieldID" FROM fields WHERE "fieldName" = 'DOI')
    LEFT JOIN (SELECT DISTINCT "parentItemID" FROM "itemAttachments" WHERE path IS NOT NULL
      AND (lower(COALESCE("contentType", '')) LIKE '%%pdf%%' OR lower(path) LIKE '%%.pdf')) pdf
      ON pdf."parentItemID" = m."itemID"
    LEFT JOIN "itemFullText" ft ON ft."itemID" = m."itemID" AND ft.state = 'done'`, where)

	o := &Overview{JournalCount: len(BasketJournals)}
	err = s.pool.QueryRow(ctx, q, p.values...).Scan(
		&o.TotalItems, &o.TotalAuthors, &o.WithDoi, &o.WithPdf, &o.WithMarkdown)
	if err != nil {
		return nil, err
	}
	return o, nil
}

// GetOpenTimeline ports getOpenTimeline().
func (s *Store) GetOpenTimeline(ctx context.Context, f Filters) ([]TimelinePoint, error) {
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}
	p := &queryParams{}
	where := buildOpenWhere(f, "", ids, p)

	q := fmt.Sprintf(`
    SELECT substring(v.value from '(1[5-9][0-9]{2}|20[0-9]{2})') AS year,
           COUNT(DISTINCT i."itemID")::int AS count
    FROM items i
    JOIN "itemData" d ON d."itemID" = i."itemID"
    JOIN fields f ON f."fieldID" = d."fieldID" AND f."fieldName" = 'date'
    JOIN "itemDataValues" v ON v."valueID" = d."valueID"
    WHERE %s
    GROUP BY year
    HAVING substring(v.value from '(1[5-9][0-9]{2}|20[0-9]{2})') IS NOT NULL
    ORDER BY year ASC`, where)

	rows, err := s.pool.Query(ctx, q, p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	maxYear := time.Now().Year() + 1
	out := make([]TimelinePoint, 0, 64)
	for rows.Next() {
		var yearStr string
		var count int
		if err := rows.Scan(&yearStr, &count); err != nil {
			return nil, err
		}
		y, err := strconv.Atoi(yearStr)
		if err != nil || y < 1990 || y > maxYear {
			continue
		}
		out = append(out, TimelinePoint{Year: y, Count: count})
	}
	return out, rows.Err()
}
