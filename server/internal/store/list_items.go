package store

import (
	"context"
	"fmt"
	"strconv"
	"strings"
)

// rankSearchHitsCte computes per-item
// MAX(ts_rank) so results can be ordered by relevance.
func rankSearchHitsCte(search string, ids *SchemaIDs, p *queryParams) (cte, join string) {
	qParam := p.add(search)
	likeParam := p.add("%" + search + "%")

	fidSQL := "NULL"
	if len(ids.SearchFieldIDs) > 0 {
		ph := make([]string, len(ids.SearchFieldIDs))
		for i, id := range ids.SearchFieldIDs {
			ph[i] = p.add(id)
		}
		fidSQL = strings.Join(ph, ",")
	}

	cte = fmt.Sprintf(`search_hits AS MATERIALIZED (
    SELECT u."itemID", MAX(u.rank)::float4 AS rank
    FROM (
      SELECT ft."itemID", ts_rank(ft.tsv, plainto_tsquery('simple', %s)) AS rank
      FROM "itemFullText" ft
      WHERE ft.state = 'done'
        AND ft.tsv @@ plainto_tsquery('simple', %s)
      UNION ALL
      SELECT d."itemID", 0::float4
      FROM "itemData" d
      JOIN "itemDataValues" v ON v."valueID" = d."valueID"
      WHERE d."fieldID" IN (%s)
        AND v.value ILIKE %s
      UNION ALL
      SELECT ic."itemID", 0::float4
      FROM "itemCreators" ic
      JOIN creators c ON c."creatorID" = ic."creatorID"
      WHERE COALESCE(c."firstName",'') || ' ' || COALESCE(c."lastName",'') ILIKE %s
         OR c."lastName" ILIKE %s
         OR c."firstName" ILIKE %s
    ) u
    GROUP BY u."itemID"
  )`, qParam, qParam, fidSQL, likeParam, likeParam, likeParam, likeParam)

	join = `JOIN search_hits sh ON sh."itemID" = i."itemID"`
	return cte, join
}

// ListOpenArticles ports searchOpenArticles() -> Items.list() for the open API.
func (s *Store) ListOpenArticles(ctx context.Context, opts ListItemsOptions) (*ArticlePage, error) {

	opts.RequireDOIForArticles = true
	opts.TopLevelOnly = true
	// The open API always sorts by date desc (dateModified when searching).
	if opts.SortField == "" {
		opts.SortField = "date"
	}
	if opts.SortDir == "" {
		opts.SortDir = "desc"
	}
	return s.listItemsCore(ctx, opts)
}

// listItemsCore is the shared implementation behind the open and internal APIs.
func (s *Store) listItemsCore(ctx context.Context, opts ListItemsOptions) (*ArticlePage, error) {
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}
	f := opts.Filters
	page := f.Page
	if page < 1 {
		page = 1
	}
	pageSize := f.PageSize
	if pageSize < 1 {
		pageSize = 20
	}
	if pageSize > 200 {
		pageSize = 200
	}
	search := strings.TrimSpace(opts.Search)
	offset := (page - 1) * pageSize

	p := &queryParams{}
	where := make([]string, 0, 8)
	joins := make([]string, 0, 8)

	if !opts.IncludeDeleted {
		where = append(where, "i.deleted = 0")
	}
	// TopLevelOnly is true for every open-API and internal-API request that
	// does not pass ?topLevel=false. Not filtering here would leak attachment
	// and note rows as if they were articles.
	if opts.TopLevelOnly {
		where = append(where, `i."parentItemID" IS NULL`)
	}

	if opts.CreatorID != nil {
		where = append(where, creatorItemPredicate(p.add(*opts.CreatorID)))
	}
	if opts.Collection != "" {
		where = append(where, fmt.Sprintf(`EXISTS (
      SELECT 1 FROM "collectionItems" ci
      JOIN collections c ON c."collectionID" = ci."collectionID"
      WHERE ci."itemID" = i."itemID" AND c.key = %s
    )`, p.add(opts.Collection)))
	}

	// type filter (exact itemType match, unlike the open API's EXISTS form)
	if f.Type != "" {
		var typeID int
		err := s.pool.QueryRow(ctx, `SELECT "itemTypeID" FROM "itemTypes" WHERE "typeName" = $1`, f.Type).Scan(&typeID)
		if err != nil {
			// Unknown type can never match.
			return &ArticlePage{Items: []ItemJSON{}, Total: 0, Page: page, PageSize: pageSize, TotalPages: 0}, nil
		}
		where = append(where, fmt.Sprintf(`i."itemTypeID" = %s`, p.add(typeID)))
	}

	where = append(where, journalPredicate(ctx, p, f), resourceFilters(f))

	// Year window (joinScope = true).
	if f.YearFrom != nil || f.YearTo != nil {
		if ids.Date == 0 {
			return &ArticlePage{Items: []ItemJSON{}, Total: 0, Page: page, PageSize: pageSize, TotalPages: 0}, nil
		}
		dParam := p.add(ids.Date)
		yearExpr := `SUBSTRING(scope_yv.value FROM '(1[5-9][0-9]{2}|20[0-9]{2})')`
		conds := []string{}
		if f.YearFrom != nil {
			conds = append(conds, fmt.Sprintf(`%s::int >= %s`, yearExpr, p.add(*f.YearFrom)))
		}
		if f.YearTo != nil {
			conds = append(conds, fmt.Sprintf(`%s::int <= %s`, yearExpr, p.add(*f.YearTo)))
		}
		joins = append(joins,
			fmt.Sprintf(`JOIN "itemData" scope_yd ON scope_yd."itemID" = i."itemID" AND scope_yd."fieldID" = %s`, dParam),
			fmt.Sprintf(`JOIN "itemDataValues" scope_yv ON scope_yv."valueID" = scope_yd."valueID" AND %s`, strings.Join(conds, " AND ")))
	}

	// requireDoiForArticles with joinScope (LEFT JOIN variant).
	if opts.RequireDOIForArticles {
		if ids.JournalArticle == 0 {
			// no-op
		} else if ids.DOI == 0 {
			where = append(where, fmt.Sprintf(`i."itemTypeID" <> %s`, p.add(ids.JournalArticle)))
		} else {
			typeParam := p.add(ids.JournalArticle)
			doiParam := p.add(ids.DOI)
			joins = append(joins,
				fmt.Sprintf(`LEFT JOIN "itemData" scope_doi ON scope_doi."itemID" = i."itemID" AND scope_doi."fieldID" = %s`, doiParam),
				`LEFT JOIN "itemDataValues" scope_doiv ON scope_doiv."valueID" = scope_doi."valueID"`)
			where = append(where, fmt.Sprintf(`(
        i."itemTypeID" <> %s
        OR (scope_doiv.value IS NOT NULL AND BTRIM(scope_doiv.value) <> '')
      )`, typeParam))
		}
	}

	// Supported sort fields:
	//   hydrate  → runs after fields_agg exists (outer ORDER BY)
	//   prepage  → runs inside the CTE, using slim lateral joins (inner ORDER BY)
	// The direction is applied to every column so a multi-column sort reverses
	// consistently.
	dir := "DESC"
	if strings.EqualFold(opts.SortDir, "asc") {
		dir = "ASC"
	}
	sortField := opts.SortField
	if sortField == "" {
		sortField = "dateModified"
	}
	libraryRows := opts.LibraryRows && sortField == "dateModified"

	// addSlimJoin registers a LEFT JOIN LATERAL on a field value and returns
	// the alias, so the prepage ORDER BY can reference it.
	addSlimJoin := func(alias, field string) string {
		fid := 0
		switch field {
		case "title":
			fid = ids.Title
		case "date":
			fid = ids.Date
		case "volume":
			fid = ids.Volume
		case "issue":
			fid = ids.Issue
		case "pages":
			fid = ids.Pages
		}
		if fid == 0 {
			return ""
		}
		n := p.add(fid)
		joins = append(joins, fmt.Sprintf(`LEFT JOIN LATERAL (
      SELECT v.value
      FROM "itemData" d
      JOIN "itemDataValues" v ON v."valueID" = d."valueID"
      WHERE d."itemID" = i."itemID" AND d."fieldID" = %s
    ) %s ON true`, n, alias))
		return alias
	}

	vip := func(a, b, c string) string {
		return fmt.Sprintf(`COALESCE(NULLIF(SUBSTRING(%s.value FROM '^[0-9]+'),'')::INTEGER, 999999) %s, `+
			`COALESCE(NULLIF(SUBSTRING(%s.value FROM '^[0-9]+'),'')::INTEGER, 999999) %s, `+
			`COALESCE(NULLIF(SUBSTRING(%s.value FROM '^[0-9]+'),'')::INTEGER, 999999) %s`,
			a, dir, b, dir, c, dir)
	}
	vipHydrate := func() string {
		return fmt.Sprintf(`COALESCE(NULLIF(SUBSTRING(fields_agg.fields->>'volume' FROM '^[0-9]+'),'')::INTEGER, 999999) %s, `+
			`COALESCE(NULLIF(SUBSTRING(fields_agg.fields->>'issue' FROM '^[0-9]+'),'')::INTEGER, 999999) %s, `+
			`COALESCE(NULLIF(SUBSTRING(fields_agg.fields->>'pages' FROM '^[0-9]+'),'')::INTEGER, 999999) %s`,
			dir, dir, dir)
	}

	var cte, searchJoin, q, orderSQL, prepageOrderSQL string
	staged := search != "" && (!s.legacySearch || f.SearchIn != "")
	if search != "" {
		cte, searchJoin, q = s.searchJoin(search, ids, p, f)
		orderSQL = `sh.rank DESC, i."dateModified" ` + dir + `, i."itemID" ` + dir
		prepageOrderSQL = `i.search_rank DESC, i."dateModified" ` + dir + `, i."itemID" ` + dir
	} else {
		switch sortField {
		case "title":
			if a := addSlimJoin("sort_title", "title"); a != "" {
				orderSQL = fmt.Sprintf(`LOWER(%s.value) %s, i."itemID" %s`, a, dir, dir)
				prepageOrderSQL = fmt.Sprintf(`LOWER(fields_agg.fields->>'title') %s, i."itemID" %s`, dir, dir)
			}
		case "authorDate":
			if a := addSlimJoin("sort_date", "date"); a != "" {
				orderSQL = fmt.Sprintf(`SUBSTRING(COALESCE(%s.value, ''), 1, 4) DESC, i."dateModified" DESC, i."itemID" DESC`, a)
				prepageOrderSQL = `SUBSTRING(COALESCE(fields_agg.fields->>'date', ''), 1, 4) DESC, i."dateModified" DESC, i."itemID" DESC`
			}
		case "date":
			if a := addSlimJoin("sort_date", "date"); a != "" {
				orderSQL = fmt.Sprintf(`SUBSTRING(%s.value, 1, 4) %s, i."itemID" %s`, a, dir, dir)
				prepageOrderSQL = fmt.Sprintf(`SUBSTRING(fields_agg.fields->>'date', 1, 4) %s, i."itemID" %s`, dir, dir)
			}
		case "vip":
			v := addSlimJoin("sort_volume", "volume")
			iAlias := addSlimJoin("sort_issue", "issue")
			pAlias := addSlimJoin("sort_pages", "pages")
			if v != "" && iAlias != "" && pAlias != "" {
				orderSQL = vip(v, iAlias, pAlias) + fmt.Sprintf(`, i."itemID" %s`, dir)
				prepageOrderSQL = vipHydrate() + fmt.Sprintf(`, i."itemID" %s`, dir)
			}
		case "itemType":
			joins = append(joins, `JOIN "itemTypes" sort_it ON sort_it."itemTypeID" = i."itemTypeID"`)
			orderSQL = fmt.Sprintf(`sort_it."typeName" %s, i."itemID" %s`, dir, dir)
			prepageOrderSQL = fmt.Sprintf(`it."typeName" %s, i."itemID" %s`, dir, dir)
		case "dateAdded":
			orderSQL = fmt.Sprintf(`i."dateAdded" %s, i."itemID" %s`, dir, dir)
			prepageOrderSQL = orderSQL
		default: // dateModified
			orderSQL = fmt.Sprintf(`i."dateModified" %s, i."itemID" %s`, dir, dir)
			prepageOrderSQL = orderSQL
		}
		if orderSQL == "" {
			orderSQL = fmt.Sprintf(`i."dateModified" %s, i."itemID" %s`, dir, dir)
			prepageOrderSQL = orderSQL
		}
	}

	// Freeze the join/where text only after every conditional join is appended.
	whereSQL := "TRUE " + conjunction(where)
	scopeJoins := strings.Join(joins, "\n")

	countSQL := fmt.Sprintf(`SELECT COUNT(*)::int FROM items i %s %s WHERE %s`, searchJoin, scopeJoins, whereSQL)
	if cte != "" {
		countSQL = "WITH " + cte + " " + countSQL
	}
	countParams := p.values
	var limit any = pageSize
	if opts.exportBatch != nil {
		// LIMIT NULL lets the export read a single snapshot in batches.
		limit = nil
	}
	limitParam := p.add(limit)
	offsetParam := p.add(offset)

	// The legacy path builds a snippet for every row on the page.
	var ftsSelect, headlineJoin string
	if search != "" && !staged && !libraryRows {
		qIdx := p.add(search)
		ftsSelect = `,
       ft_hit."fulltextSnippet" AS "fulltextSnippet",
       COALESCE(ft_hit."fulltextHit", false) AS "fulltextHit"`
		headlineJoin = fmt.Sprintf(`
     LEFT JOIN LATERAL (
       SELECT
         regexp_replace(
           ts_headline(
             'simple',
             ft."plainText",
             plainto_tsquery('simple', %s),
             'MaxFragments=2, MaxWords=25, MinWords=5, FragmentDelimiter= … '
           ),
           '</?b>',
           '',
           'g'
         ) AS "fulltextSnippet",
         (ft.tsv @@ plainto_tsquery('simple', %s)) AS "fulltextHit"
       FROM "itemFullText" ft
       WHERE ft."itemID" = i."itemID"
         AND ft.state = 'done'
         AND ft.tsv IS NOT NULL
         AND ft."plainText" IS NOT NULL
     ) ft_hit ON true`, qIdx, qIdx)
		if f.Compact {
			headlineJoin += " " + strings.ReplaceAll(legacySourcesSQL, "/*like*/", p.add("%"+search+"%"))
			ftsSelect = compactPreview(qIdx, f)
		}
	}

	// Keep the window narrow and let PostgreSQL use a bounded top-N sort.
	// Metadata, creators and snippets are only hydrated for the requested page.
	prefix := "WITH "
	rankColumns, pageRank := "", ""
	if cte != "" {
		prefix += cte + ", "
		rankColumns = ", sh.rank AS search_rank"
		pageRank = ", p.search_rank"
	}
	hydration := hydrateJoins
	if libraryRows {
		hydration = libraryJoins
	}
	var sql string
	if staged {
		sql = stagedPage(searchJoin+" "+scopeJoins, whereSQL, q, dir, limitParam, offsetParam, hydration, !libraryRows && opts.exportBatch == nil, f)
	} else {
		sql = fmt.Sprintf(`%s page_ids AS MATERIALIZED (
  SELECT i."itemID", COUNT(*) OVER()::int AS _total %s
  FROM items i %s %s WHERE %s
  ORDER BY %s LIMIT %s OFFSET %s
 ), page_items AS (
  SELECT i.*,p._total %s FROM page_ids p JOIN items i USING("itemID")
 )
 SELECT i.*,it."typeName" AS "itemTypeName",
   COALESCE(fields_agg.fields,'{}'::json) AS fields,
   COALESCE(creators_agg.creators,'[]'::json) AS creators %s
 FROM page_items i %s %s ORDER BY %s`, prefix, rankColumns, searchJoin, scopeJoins, whereSQL, orderSQL, limitParam, offsetParam, pageRank, ftsSelect, hydration, headlineJoin, prepageOrderSQL)
	}

	rows, err := s.pool.Query(ctx, sql, p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]ItemJSON, 0, pageSize)
	total := 0
	for rows.Next() {
		it, t, err := scanItemRow(rows)
		if err != nil {
			return nil, err
		}
		total = t
		out = append(out, it)
		if opts.exportBatch != nil && len(out) == pageSize {
			opts.exportBatch(out)
			out = out[:0]
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if opts.exportBatch != nil {
		if len(out) > 0 {
			opts.exportBatch(out)
		}
		return &ArticlePage{Total: total}, nil
	}
	// An empty first page already establishes the total. A later empty page
	// needs a count with the original filters, without rank or snippet work.
	if len(out) == 0 && offset > 0 {
		if err := s.pool.QueryRow(ctx, countSQL, countParams...).Scan(&total); err != nil {
			return nil, err
		}
	}

	totalPages := 0
	if total > 0 {
		totalPages = (total + pageSize - 1) / pageSize
	}
	if err := s.loadResources(ctx, out); err != nil {
		return nil, err
	}
	return &ArticlePage{Items: out, Total: total, Page: page, PageSize: pageSize, TotalPages: totalPages}, nil
}

// ListInternalItems is the internal /api/items entry point. It shares the list
// implementation with the open API; the only behavioural differences are the
// IncludeDeleted / TopLevelOnly flags, which the caller sets.
func (s *Store) ListInternalItems(ctx context.Context, opts ListItemsOptions) (*ArticlePage, error) {
	return s.listItemsCore(ctx, opts)
}

func conjunction(where []string) string {
	if len(where) == 0 {
		return ""
	}
	return "AND " + strings.Join(where, " AND ")
}

func creatorItemPredicate(placeholder string) string {
	return fmt.Sprintf(`EXISTS (SELECT 1 FROM "itemCreators" ic WHERE ic."itemID" = i."itemID" AND ic."creatorID" = %s)`, placeholder)
}

// atoiDefault is a small helper used by handlers
func atoiDefault(s string, def int) int {
	if s == "" {
		return def
	}
	if n, err := strconv.Atoi(s); err == nil {
		return n
	}
	return def
}
