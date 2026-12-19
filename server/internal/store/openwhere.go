package store

import (
	"context"
	"fmt"
	"strconv"
	"strings"
)

// queryParams accumulates positional parameters in the same order the JS code
// does, so the generated placeholders line up 1:1.
type queryParams struct {
	values []any
}

func (p *queryParams) add(v any) string {
	p.values = append(p.values, v)
	return "$" + strconv.Itoa(len(p.values))
}

// SchemaIDs caches the dictionary lookups the query builder needs.
type SchemaIDs struct {
	PublicationTitle int
	Date             int
	DOI              int
	JournalArticle   int
	SearchFieldIDs   []int

	// Sortable field IDs (ITEM_SORT_FIELDS.prepageFields).
	Title    int
	Abstract int
	Volume   int
	Issue    int
	Pages    int
}

// LoadSchemaIDs resolves the field/itemType IDs used by the open API.
//
// The JS side keeps these in a process-wide cache; we resolve once per request
// set instead, which is cheaper than an extra query per predicate and avoids
// staleness after schema changes.
func (s *Store) LoadSchemaIDs(ctx context.Context) (*SchemaIDs, error) {
	ids := &SchemaIDs{}

	rows, err := s.pool.Query(ctx, `SELECT "fieldName", "fieldID" FROM fields`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	byName := map[string]int{}
	for rows.Next() {
		var name string
		var id int
		if err := rows.Scan(&name, &id); err != nil {
			return nil, err
		}
		byName[name] = id
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	ids.PublicationTitle = byName["publicationTitle"]
	ids.Date = byName["date"]
	ids.DOI = byName["DOI"]
	ids.Title = byName["title"]
	ids.Abstract = byName["abstractNote"]
	ids.Volume = byName["volume"]
	ids.Issue = byName["issue"]
	ids.Pages = byName["pages"]
	for _, n := range []string{"title", "abstractNote", "publicationTitle", "DOI"} {
		if id, ok := byName[n]; ok {
			ids.SearchFieldIDs = append(ids.SearchFieldIDs, id)
		}
	}

	err = s.pool.QueryRow(ctx, `SELECT "itemTypeID" FROM "itemTypes" WHERE "typeName" = 'journalArticle'`).Scan(&ids.JournalArticle)
	if err != nil {
		// Missing type is not fatal: the JS code simply skips the DOI predicate.
		ids.JournalArticle = 0
	}
	return ids, nil
}

// Facets use their DOI join for both visibility and availability counts.
func (s *Store) buildOpenWhere(ctx context.Context, f Filters, ids *SchemaIDs, p *queryParams, joinedDOI bool) string {
	where := make([]string, 0, 8)

	where = append(where, "i.deleted = 0", `i."parentItemID" IS NULL`)

	where = append(where, journalPredicate(ctx, p, f))

	// Type filter.
	if f.Type != "" {
		param := p.add(f.Type)
		where = append(where, fmt.Sprintf(`EXISTS (
      SELECT 1 FROM "itemTypes" filter_type
      WHERE filter_type."itemTypeID" = i."itemTypeID" AND filter_type."typeName" = %s
    )`, param))
	}

	// Year window.
	if f.YearFrom != nil || f.YearTo != nil {
		clauses := []string{}
		if f.YearFrom != nil {
			param := p.add(strconv.Itoa(*f.YearFrom))
			clauses = append(clauses, fmt.Sprintf(
				`substring(year_v.value from '(1[5-9][0-9]{2}|20[0-9]{2})') >= %s`, param))
		}
		if f.YearTo != nil {
			param := p.add(strconv.Itoa(*f.YearTo))
			clauses = append(clauses, fmt.Sprintf(
				`substring(year_v.value from '(1[5-9][0-9]{2}|20[0-9]{2})') <= %s`, param))
		}
		where = append(where, fmt.Sprintf(`EXISTS (
      SELECT 1 FROM "itemData" year_d
      JOIN fields year_f ON year_f."fieldID" = year_d."fieldID" AND year_f."fieldName" = 'date'
      JOIN "itemDataValues" year_v ON year_v."valueID" = year_d."valueID"
      WHERE year_d."itemID" = i."itemID" AND %s
    )`, strings.Join(clauses, " AND ")))
	}

	where = append(where, resourceFilters(f))
	if f.Q != "" {
		if s.legacySearch && f.SearchIn == "" {
			where = append(where, openSearchFilter(f.Q, ids, p))
		} else {
			hits, _ := stagedHits(f.Q, ids, p, f)
			where = append(where, `i."itemID" IN (SELECT "itemID" FROM (`+hits+`) hits)`)
		}
	}

	// appendDoiRequiredForArticles: journalArticle rows must carry a DOI.
	if !joinedDOI && ids.JournalArticle != 0 {
		if ids.DOI == 0 {
			param := p.add(ids.JournalArticle)
			where = append(where, fmt.Sprintf(`i."itemTypeID" <> %s`, param))
		} else {
			typeParam := p.add(ids.JournalArticle)
			doiParam := p.add(ids.DOI)
			where = append(where, fmt.Sprintf(`(
    i."itemTypeID" <> %s
    OR EXISTS (
      SELECT 1 FROM "itemData" doi_d
      JOIN "itemDataValues" doi_v ON doi_v."valueID" = doi_d."valueID"
      WHERE doi_d."itemID" = i."itemID"
        AND doi_d."fieldID" = %s
        AND BTRIM(doi_v.value) <> ''
    )
  )`, typeParam, doiParam))
		}
	}

	return strings.Join(where, " AND ")
}

// Build the set of matches once so both summary queries can use the trgm and GIN indexes.
func openSearchFilter(needle string, ids *SchemaIDs, p *queryParams) string {
	likeParam := p.add("%" + needle + "%")
	ftsParam := p.add(needle)

	fieldParams := "NULL"
	if len(ids.SearchFieldIDs) > 0 {
		ph := make([]string, len(ids.SearchFieldIDs))
		for i, id := range ids.SearchFieldIDs {
			ph[i] = p.add(id)
		}
		fieldParams = strings.Join(ph, ",")
	}

	return fmt.Sprintf(`i."itemID" IN (
        SELECT ft."itemID"
        FROM "itemFullText" ft
        WHERE ft.state = 'done'
          AND ft.tsv @@ plainto_tsquery('simple', %s)
        UNION
        SELECT d."itemID"
        FROM "itemData" d
        JOIN "itemDataValues" v ON v."valueID" = d."valueID"
        WHERE d."fieldID" IN (%s)
          AND v.value ILIKE %s
        UNION
        SELECT ic."itemID"
        FROM "itemCreators" ic
        JOIN creators c ON c."creatorID" = ic."creatorID"
        WHERE (COALESCE(c."firstName", '') || ' ' || COALESCE(c."lastName", '')) ILIKE %s
    )`, ftsParam, fieldParams, likeParam, likeParam)
}
