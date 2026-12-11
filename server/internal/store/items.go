package store

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
)

// Creator is one entry of an item's creators array.
type Creator struct {
	ID          int    `json:"id"`
	FirstName   string `json:"firstName"`
	LastName    string `json:"lastName"`
	FieldMode   int    `json:"fieldMode"`
	CreatorType string `json:"creatorType"`
	OrderIndex  int    `json:"orderIndex"`
}

// ItemJSON is the wire shape produced by Item.toJSON().
//
// Field order matters: the contract test compares bodies byte-for-byte.
type ItemJSON struct {
	ID           int            `json:"id"`
	Key          string         `json:"key"`
	DateAdded    string         `json:"dateAdded"`
	DateModified string         `json:"dateModified"`
	Version      int            `json:"version"`
	Deleted      bool           `json:"deleted"`
	ItemType     string         `json:"itemType"`
	ParentItemID *int           `json:"parentItemID"`
	Fields       *OrderedObject `json:"fields"`
	Creators     []Creator      `json:"creators"`
	*SearchMatch
}

// SearchMatch is included only when a full-text hit or snippet exists.
type SearchMatch struct {
	FulltextHit     bool    `json:"fulltextHit"`
	FulltextSnippet *string `json:"fulltextSnippet"`
}

// ArticlePage is the /articles payload.
type ArticlePage struct {
	Items      []ItemJSON `json:"items"`
	Total      int        `json:"total"`
	Page       int        `json:"page"`
	PageSize   int        `json:"pageSize"`
	TotalPages int        `json:"totalPages"`
}

// ITEM_HYDRATE_JOINS from itemRepo.js.
const hydrateJoins = `
       JOIN "itemTypes" it ON it."itemTypeID" = i."itemTypeID"
       LEFT JOIN LATERAL (
         SELECT json_object_agg(f."fieldName", v.value ORDER BY d."fieldID") AS fields
         FROM "itemData" d
         JOIN fields f ON f."fieldID" = d."fieldID"
         JOIN "itemDataValues" v ON v."valueID" = d."valueID"
         WHERE d."itemID" = i."itemID"
       ) fields_agg ON true
       LEFT JOIN LATERAL (
         SELECT json_agg(json_build_object(
           'id', c."creatorID", 'firstName', c."firstName", 'lastName', c."lastName",
           'fieldMode', c."fieldMode", 'creatorType', ct."creatorType", 'orderIndex', ic."orderIndex"
         ) ORDER BY ic."orderIndex") AS creators
         FROM "itemCreators" ic
         JOIN creators c ON c."creatorID" = ic."creatorID"
         JOIN "creatorTypes" ct ON ct."creatorTypeID" = ic."creatorTypeID"
         WHERE ic."itemID" = i."itemID"
       ) creators_agg ON true`

// ListItemsOptions mirrors the options Items.list() receives from the open API.
type ListItemsOptions struct {
	Filters               Filters
	Search                string // trimmed free-text search, empty when absent
	BasketOnly            bool
	RequireDOIForArticles bool
	// IncludeDeleted and TopLevelOnly are internal-API knobs. The open API
	// always leaves IncludeDeleted false and sets TopLevelOnly true.
	IncludeDeleted bool
	TopLevelOnly   bool
	CreatorID      *int
	Collection     string
	// SortField/SortDir default to dateModified/desc on the internal API; the
	// open API always asks for date/desc.
	SortField string
	SortDir   string
}

// rankSearchHitsCte is appendSearchHitsCte() from itemRepo.js: it needs per-item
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
	opts.BasketOnly = true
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

	// Journal scope (joinScope = true).
	journalList := []string{}
	if f.Journal != "" && f.Journal != UnfiledName {
		journalList = []string{f.Journal}
	} else if f.Journal == "" && len(f.Journals) > 0 {
		journalList = f.Journals
	} else if f.Journal == "" && opts.BasketOnly {
		journalList = BasketJournals
	}

	if f.Journal == UnfiledName {
		if ids.PublicationTitle == 0 {
			return &ArticlePage{Items: []ItemJSON{}, Total: 0, Page: page, PageSize: pageSize, TotalPages: 0}, nil
		}
		jParam := p.add(ids.PublicationTitle)
		wl := make([]string, len(BasketJournals))
		for i, j := range BasketJournals {
			wl[i] = p.add(j)
		}
		where = append(where, fmt.Sprintf(`NOT EXISTS (
      SELECT 1 FROM "itemData" d
      JOIN "itemDataValues" v ON v."valueID"=d."valueID"
      WHERE d."itemID"=i."itemID" AND d."fieldID"=%s AND v.value IN (%s)
    )`, jParam, strings.Join(wl, ",")))
	} else if len(journalList) > 0 {
		if ids.PublicationTitle == 0 {
			return &ArticlePage{Items: []ItemJSON{}, Total: 0, Page: page, PageSize: pageSize, TotalPages: 0}, nil
		}
		jParam := p.add(ids.PublicationTitle)
		vParam := p.add(journalList)
		joins = append(joins,
			fmt.Sprintf(`JOIN "itemData" scope_jd ON scope_jd."itemID" = i."itemID" AND scope_jd."fieldID" = %s`, jParam),
			fmt.Sprintf(`JOIN "itemDataValues" scope_jv ON scope_jv."valueID" = scope_jd."valueID" AND scope_jv.value = ANY(%s::text[])`, vParam))
	}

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

	// Sorting. Mirrors ITEM_SORT_FIELDS in itemRepo.js:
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

	var cte, searchJoin, orderSQL, prepageOrderSQL string
	if search != "" {
		cte, searchJoin = rankSearchHitsCte(search, ids, p)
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

	limitParam := p.add(pageSize)
	offsetParam := p.add(offset)

	// ts_headline CTE段：仅搜索时生效，参数在 CTE 之后追加。
	var ftsSelect, headlineJoin string
	if search != "" {
		qIdx := p.add(search)
		ftsSelect = `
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
	}

	var sql string
	if search != "" {
		sql = fmt.Sprintf(`WITH %s,
      scoped AS MATERIALIZED (
        SELECT i.*, sh.rank AS search_rank, COUNT(*) OVER()::int AS _total,
          ROW_NUMBER() OVER (ORDER BY %s) AS _rn
        FROM items i
        %s
        %s
        WHERE %s
      ),
      page_items AS MATERIALIZED (
        SELECT * FROM scoped
        WHERE _rn > %s AND _rn <= %s + %s
      )
      SELECT i.*, it."typeName" AS "itemTypeName",
       COALESCE(fields_agg.fields, '{}'::json) AS fields,
       COALESCE(creators_agg.creators, '[]'::json) AS creators,
       %s
      FROM page_items i
      %s
      %s
      ORDER BY %s`,
			cte, orderSQL, searchJoin, scopeJoins, whereSQL,
			offsetParam, offsetParam, limitParam,
			ftsSelect, hydrateJoins, headlineJoin,
			prepageOrderSQL)
	} else {
		// Single pass: count with a window, then hydrate only the page.
		sql = fmt.Sprintf(`WITH scoped AS MATERIALIZED (
        SELECT i.*, COUNT(*) OVER()::int AS _total,
          ROW_NUMBER() OVER (ORDER BY %s) AS _rn
        FROM items i
        %s
        WHERE %s
      ),
      page_items AS MATERIALIZED (
        SELECT * FROM scoped
        WHERE _rn > %s AND _rn <= %s + %s
      )
      SELECT i.*, it."typeName" AS "itemTypeName",
       COALESCE(fields_agg.fields, '{}'::json) AS fields,
       COALESCE(creators_agg.creators, '[]'::json) AS creators
      FROM page_items i
      %s
      ORDER BY %s`,
			orderSQL, scopeJoins, whereSQL,
			offsetParam, offsetParam, limitParam,
			hydrateJoins, prepageOrderSQL)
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
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// When the page is past the end no rows come back, so the window COUNT in
	// the CTE never materialises. The Node implementation still reports the
	// real total here, so fall back to a separate count that uses only the
	// scope params (page/limit params are appended after scopeParamCount).
	if len(out) == 0 {
		// Rebuild the count query from scratch: reusing the list params is
		// unsafe because the search path appends CTE/headline params after the
		// scope ones, so a prefix slice would not line up with the SQL.
		total, err = s.countOpenArticles(ctx, opts, ids)
		if err != nil {
			return nil, err
		}
	}

	totalPages := 0
	if total > 0 {
		totalPages = (total + pageSize - 1) / pageSize
	}
	return &ArticlePage{Items: out, Total: total, Page: page, PageSize: pageSize, TotalPages: totalPages}, nil
}

// scanItemRow reads the hydrated item row by column name.
//
// It works on the raw wire bytes (rows.RawValues) rather than decoded values,
// because pgx decodes json/jsonb into Go maps, which loses key order. The
// contract test compares response bodies byte-for-byte, and the Node server
// emits `fields` in the order PostgreSQL aggregated it.
//
// Scanning by name (rather than position) is deliberate: the SELECT starts with
// `i.*`, so adding a column to items would silently shift a positional scan.
//
// rows.RawValues() is only valid after rows.Next() has advanced to a row, which
// the caller guarantees.
func scanItemRow(rows pgx.Rows) (ItemJSON, int, error) {
	var it ItemJSON

	rawValues := rows.RawValues()
	byName := make(map[string][]byte, len(rawValues))
	for i, fd := range rows.FieldDescriptions() {
		byName[string(fd.Name)] = rawValues[i]
	}

	str := func(name string) string {
		b, ok := byName[name]
		if !ok || b == nil {
			return ""
		}
		return string(b)
	}
	// RawValues are in the wire format (binary for int4/int8), so numeric
	// columns must be decoded rather than parsed as text.
	num := func(name string) int64 {
		b, ok := byName[name]
		if !ok || b == nil {
			return 0
		}
		switch len(b) {
		case 2: // int2
			return int64(int16(uint16(b[0])<<8 | uint16(b[1])))
		case 4: // int4
			return int64(int32(uint32(b[0])<<24 | uint32(b[1])<<16 | uint32(b[2])<<8 | uint32(b[3])))
		case 8: // int8
			var v int64
			for _, x := range b {
				v = v<<8 | int64(x)
			}
			return v
		}
		n, err := strconv.ParseInt(string(b), 10, 64)
		if err != nil {
			return 0
		}
		return n
	}
	// toJson wraps a raw json/jsonb column as-is so key order survives.
	toJSON := func(name string) json.RawMessage {
		b := byName[name]
		if b == nil || len(b) == 0 {
			return nil
		}
		return json.RawMessage(b)
	}

	it.ID = int(num("itemID"))
	it.Key = str("key")
	it.DateAdded = str("dateAdded")
	it.DateModified = str("dateModified")
	it.Version = int(num("version"))
	it.Deleted = num("deleted") != 0
	it.ItemType = str("itemTypeName")

	if byName["parentItemID"] != nil {
		parent := int(num("parentItemID"))
		it.ParentItemID = &parent
	}

	fieldsRaw := toJSON("fields")
	if fieldsRaw != nil {
		it.Fields = &OrderedObject{}
		if err := it.Fields.UnmarshalJSON(fieldsRaw); err != nil {
			return it, 0, fmt.Errorf("decode fields: %w", err)
		}
	}
	if it.Fields == nil {
		it.Fields = NewOrderedObject()
	}

	if creatorsRaw := toJSON("creators"); creatorsRaw != nil {
		if err := json.Unmarshal(creatorsRaw, &it.Creators); err != nil {
			return it, 0, fmt.Errorf("decode creators: %w", err)
		}
	}
	if it.Creators == nil {
		it.Creators = []Creator{}
	}

	// Search responses add fulltextHit/fulltextSnippet. The Node side only
	// includes them when the snippet is non-empty or the hit is true.
	snippet := str("fulltextSnippet")
	hit := str("fulltextHit") == "\x01" || str("fulltextHit") == "t"
	if hit || snippet != "" {
		it.SearchMatch = &SearchMatch{FulltextHit: hit}
		if snippet != "" {
			it.SearchMatch.FulltextSnippet = &snippet
		}
	}

	return it, int(num("_total")), nil
}

// countOpenArticles recomputes the total for a filter set without pagination.
//
// It exists because a page past the end returns no rows, which means the
// window COUNT in the list query never runs.
func conjunction(where []string) string {
	if len(where) == 0 {
		return ""
	}
	return "AND " + strings.Join(where, " AND ")
}

func creatorItemPredicate(placeholder string) string {
	return fmt.Sprintf(`EXISTS (SELECT 1 FROM "itemCreators" ic WHERE ic."itemID" = i."itemID" AND ic."creatorID" = %s)`, placeholder)
}

func (s *Store) countOpenArticles(ctx context.Context, opts ListItemsOptions, ids *SchemaIDs) (int, error) {
	// Reuse the list path with pageSize 1 and page 1, then ask for the total
	// only when the caller needs it. Simplest correct approach: run the count
	// via a dedicated statement mirroring the list's scope.
	p := &queryParams{}
	where := []string{}
	if !opts.IncludeDeleted {
		where = append(where, "i.deleted = 0")
	}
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
	joins := []string{}

	if opts.Filters.Type != "" {
		var typeID int
		err := s.pool.QueryRow(ctx, `SELECT "itemTypeID" FROM "itemTypes" WHERE "typeName" = $1`, opts.Filters.Type).Scan(&typeID)
		if err != nil {
			return 0, nil
		}
		where = append(where, fmt.Sprintf(`i."itemTypeID" = %s`, p.add(typeID)))
	}

	journalList := []string{}
	f := opts.Filters
	if f.Journal != "" && f.Journal != UnfiledName {
		journalList = []string{f.Journal}
	} else if f.Journal == "" && len(f.Journals) > 0 {
		journalList = f.Journals
	} else if f.Journal == "" && opts.BasketOnly {
		journalList = BasketJournals
	}
	if len(journalList) > 0 && ids.PublicationTitle != 0 {
		jParam := p.add(ids.PublicationTitle)
		vParam := p.add(journalList)
		joins = append(joins,
			fmt.Sprintf(`JOIN "itemData" scope_jd ON scope_jd."itemID" = i."itemID" AND scope_jd."fieldID" = %s`, jParam),
			fmt.Sprintf(`JOIN "itemDataValues" scope_jv ON scope_jv."valueID" = scope_jd."valueID" AND scope_jv.value = ANY(%s::text[])`, vParam))
	}
	if f.YearFrom != nil || f.YearTo != nil {
		if ids.Date == 0 {
			return 0, nil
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
	if opts.RequireDOIForArticles && ids.JournalArticle != 0 && ids.DOI != 0 {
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

	search := strings.TrimSpace(opts.Search)
	cte := ""
	if search != "" {
		var join string
		cte, join = rankSearchHitsCte(search, ids, p)
		joins = append(joins, join)
	}

	prefix := ""
	if cte != "" {
		prefix = "WITH " + cte
	}
	sql := fmt.Sprintf(`%s
    SELECT COUNT(*)::int FROM items i
    %s
    WHERE TRUE %s`, prefix, strings.Join(joins, "\n"), conjunction(where))

	var total int
	if err := s.pool.QueryRow(ctx, sql, p.values...).Scan(&total); err != nil {
		return 0, err
	}
	return total, nil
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

// ListInternalItems is the internal /api/items entry point. It shares the list
// implementation with the open API; the only behavioural differences are the
// IncludeDeleted / TopLevelOnly flags, which the caller sets.
func (s *Store) ListInternalItems(ctx context.Context, opts ListItemsOptions) (*ArticlePage, error) {
	return s.listItemsCore(ctx, opts)
}
