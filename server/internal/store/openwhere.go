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
	Title  int
	Volume int
	Issue  int
	Pages  int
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

// buildOpenWhere mirrors buildOpenWhere() in openApiRepo.js.
//
// Returns the SQL fragment to put after `WHERE` and the accumulated params.
// needle is the trimmed `q` value (may be empty); when non-empty the caller is
// expected to prepend the search-hits CTE.
func buildOpenWhere(f Filters, needle string, ids *SchemaIDs, p *queryParams) string {
	where := make([]string, 0, 8)

	where = append(where, "i.deleted = 0", `i."parentItemID" IS NULL`)

	// Basket scope: the item must carry a publicationTitle inside the whitelist.
	placeholders := make([]string, len(BasketJournals))
	for i, j := range BasketJournals {
		placeholders[i] = p.add(j)
	}
	where = append(where, fmt.Sprintf(`EXISTS (
      SELECT 1 FROM "itemData" scope_d
      JOIN fields scope_f ON scope_f."fieldID" = scope_d."fieldID" AND scope_f."fieldName" = 'publicationTitle'
      JOIN "itemDataValues" scope_v ON scope_v."valueID" = scope_d."valueID"
      WHERE scope_d."itemID" = i."itemID" AND scope_v.value IN (%s)
    )`, strings.Join(placeholders, ",")))

	// Journal filter.
	journalList := []string{}
	if f.Journal != "" {
		journalList = []string{f.Journal}
	} else if len(f.Journals) > 0 {
		journalList = f.Journals
	}
	if len(journalList) > 0 {
		jp := make([]string, len(journalList))
		for i, j := range journalList {
			jp[i] = p.add(j)
		}
		where = append(where, fmt.Sprintf(`EXISTS (
      SELECT 1 FROM "itemData" journal_d
      JOIN fields journal_f ON journal_f."fieldID" = journal_d."fieldID" AND journal_f."fieldName" = 'publicationTitle'
      JOIN "itemDataValues" journal_v ON journal_v."valueID" = journal_d."valueID"
      WHERE journal_d."itemID" = i."itemID" AND journal_v.value IN (%s)
    )`, strings.Join(jp, ",")))
	}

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

	// Text search (only when no hit-side CTE is used).
	if needle != "" {
		likeParam := p.add("%" + needle + "%")
		ftsParam := p.add(needle)
		where = append(where, fmt.Sprintf(`(
      EXISTS (
        SELECT 1 FROM "itemData" search_d
        JOIN fields search_f ON search_f."fieldID" = search_d."fieldID"
        JOIN "itemDataValues" search_v ON search_v."valueID" = search_d."valueID"
        WHERE search_d."itemID" = i."itemID"
          AND search_f."fieldName" IN ('title','abstractNote','publicationTitle','DOI')
          AND search_v.value ILIKE %s
      )
      OR EXISTS (
        SELECT 1 FROM "itemCreators" search_ic
        JOIN creators search_c ON search_c."creatorID" = search_ic."creatorID"
        WHERE search_ic."itemID" = i."itemID"
          AND (COALESCE(search_c."firstName", '') || ' ' || COALESCE(search_c."lastName", '')) ILIKE %s
      )
      OR EXISTS (
        SELECT 1 FROM "itemFullText" search_ft
        WHERE search_ft."itemID" = i."itemID" AND search_ft.state = 'done'
          AND search_ft.tsv @@ plainto_tsquery('simple', %s)
      )
    )`, likeParam, likeParam, ftsParam))
	}

	// appendDoiRequiredForArticles: journalArticle rows must carry a DOI.
	if ids.JournalArticle != 0 {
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

// buildOpenSearchHitsCte mirrors buildOpenSearchHitsCte(): it drives the search
// from the hit side so trgm/GIN indexes are usable.
func buildOpenSearchHitsCte(needle string, ids *SchemaIDs, p *queryParams) (cte, join string) {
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

	cte = fmt.Sprintf(`search_hits AS MATERIALIZED (
      SELECT u."itemID"
      FROM (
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
      ) u
    )`, ftsParam, fieldParams, likeParam, likeParam)

	join = `JOIN search_hits sh ON sh."itemID" = i."itemID"`
	return cte, join
}
