package store

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
)

// AuthorResult is one entry of the /authors payload.
type AuthorResult struct {
	ID         int    `json:"id"`
	Name       string `json:"name"`
	PaperCount int    `json:"paperCount"`
}

// AuthorPage is the /authors payload.
type AuthorPage struct {
	Items      []AuthorResult `json:"items"`
	Total      int            `json:"total"`
	Page       int            `json:"page"`
	PageSize   int            `json:"pageSize"`
	TotalPages int            `json:"totalPages"`
}

// creatorDisplayName ports creatorDisplayName() from authorRepo.js.
func creatorDisplayName(firstName, lastName string, fieldMode int) string {
	if fieldMode == 1 || firstName == "" {
		return lastName
	}
	s := lastName + ", " + firstName
	return strings.TrimPrefix(s, ", ")
}

// SearchAuthors ports searchAuthors() for the open API.
func (s *Store) SearchAuthors(ctx context.Context, needle string, f Filters, basketOnly, requireDOI bool) (*AuthorPage, error) {
	page := f.Page
	if page < 1 {
		page = 1
	}
	pageSize := f.PageSize
	if pageSize < 1 {
		pageSize = 20
	}
	if pageSize > 100 {
		pageSize = 100
	}
	empty := &AuthorPage{Items: []AuthorResult{}, Total: 0, Page: page, PageSize: pageSize, TotalPages: 0}

	needle = strings.TrimSpace(needle)
	if needle == "" {
		return empty, nil
	}

	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}

	p := &queryParams{}
	where := []string{"i.deleted = 0", `i."parentItemID" IS NULL`}
	joins := []string{}

	if f.Type != "" {
		var typeID int
		if err := s.pool.QueryRow(ctx, `SELECT "itemTypeID" FROM "itemTypes" WHERE "typeName" = $1`, f.Type).Scan(&typeID); err != nil {
			return empty, nil
		}
		where = append(where, fmt.Sprintf(`i."itemTypeID" = %s`, p.add(typeID)))
	}

	// appendItemScopeFilters with joinScope = false (correlated EXISTS form).
	journalList := []string{}
	if f.Journal != "" && f.Journal != UnfiledName {
		journalList = []string{f.Journal}
	} else if f.Journal == "" && len(f.Journals) > 0 {
		journalList = f.Journals
	} else if f.Journal == "" && basketOnly {
		journalList = BasketJournals
	}
	if len(journalList) > 0 {
		if ids.PublicationTitle == 0 {
			return empty, nil
		}
		jParam := p.add(ids.PublicationTitle)
		ph := make([]string, len(journalList))
		for i, j := range journalList {
			ph[i] = p.add(j)
		}
		where = append(where, fmt.Sprintf(`EXISTS (
        SELECT 1 FROM "itemData" d
        JOIN "itemDataValues" v ON v."valueID"=d."valueID"
        WHERE d."itemID"=i."itemID" AND d."fieldID"=%s AND v.value IN (%s)
      )`, jParam, strings.Join(ph, ",")))
	}

	if f.YearFrom != nil || f.YearTo != nil {
		if ids.Date == 0 {
			return empty, nil
		}
		dParam := p.add(ids.Date)
		conds := []string{}
		yearExpr := `SUBSTRING(v.value FROM '(1[5-9][0-9]{2}|20[0-9]{2})')`
		if f.YearFrom != nil {
			conds = append(conds, fmt.Sprintf(`%s::int >= %s`, yearExpr, p.add(*f.YearFrom)))
		}
		if f.YearTo != nil {
			conds = append(conds, fmt.Sprintf(`%s::int <= %s`, yearExpr, p.add(*f.YearTo)))
		}
		where = append(where, fmt.Sprintf(`EXISTS (
        SELECT 1 FROM "itemData" d
        JOIN "itemDataValues" v ON v."valueID"=d."valueID"
        WHERE d."itemID"=i."itemID" AND d."fieldID"=%s
          AND %s
      )`, dParam, strings.Join(conds, " AND ")))
	}

	if requireDOI {
		if ids.JournalArticle != 0 {
			if ids.DOI == 0 {
				where = append(where, fmt.Sprintf(`i."itemTypeID" <> %s`, p.add(ids.JournalArticle)))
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
	}

	itemWhere := strings.Join(append(where, joins...), " AND ")

	likeParam := p.add("%" + needle + "%")
	nameMatch := fmt.Sprintf(`(
    COALESCE(c."firstName",'') || ' ' || COALESCE(c."lastName",'') ILIKE %s
    OR c."lastName" ILIKE %s
    OR c."firstName" ILIKE %s
  )`, likeParam, likeParam, likeParam)

	countSQL := fmt.Sprintf(`
    SELECT COUNT(*)::int AS cnt FROM (
      SELECT c."creatorID"
      FROM creators c
      JOIN "itemCreators" ic ON ic."creatorID" = c."creatorID"
      JOIN items i ON i."itemID" = ic."itemID"
      WHERE %s AND %s
      GROUP BY c."creatorID"
    ) t`, itemWhere, nameMatch)

	var total int
	if err := s.pool.QueryRow(ctx, countSQL, p.values...).Scan(&total); err != nil {
		return nil, err
	}
	if total == 0 {
		return empty, nil
	}

	offset := (page - 1) * pageSize
	limitParam := p.add(pageSize)
	offsetParam := p.add(offset)

	listSQL := fmt.Sprintf(`
    SELECT c."creatorID" AS id, c."firstName", c."lastName", c."fieldMode",
           COUNT(*)::int AS "paperCount"
    FROM creators c
    JOIN "itemCreators" ic ON ic."creatorID" = c."creatorID"
    JOIN items i ON i."itemID" = ic."itemID"
    WHERE %s AND %s
    GROUP BY c."creatorID"
    ORDER BY "paperCount" DESC, c."lastName" ASC, c."firstName" ASC
    LIMIT %s OFFSET %s`, itemWhere, nameMatch, limitParam, offsetParam)

	rows, err := s.pool.Query(ctx, listSQL, p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]AuthorResult, 0, pageSize)
	for rows.Next() {
		var id, fieldMode, paperCount int
		var firstName, lastName *string
		if err := rows.Scan(&id, &firstName, &lastName, &fieldMode, &paperCount); err != nil {
			return nil, err
		}
		fn, ln := "", ""
		if firstName != nil {
			fn = *firstName
		}
		if lastName != nil {
			ln = *lastName
		}
		items = append(items, AuthorResult{
			ID:         id,
			Name:       creatorDisplayName(fn, ln, fieldMode),
			PaperCount: paperCount,
		})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	totalPages := (total + pageSize - 1) / pageSize
	return &AuthorPage{Items: items, Total: total, Page: page, PageSize: pageSize, TotalPages: totalPages}, nil
}

// AuthorItemsPage includes the bibliographic records and creator's display name.
type AuthorItemsPage struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
	ArticlePage
}

func (s *Store) ListAuthorItems(ctx context.Context, id int, filters Filters) (*AuthorItemsPage, error) {
	var first, last string
	var mode int
	err := s.pool.QueryRow(ctx, `SELECT COALESCE("firstName", ''), COALESCE("lastName", ''), "fieldMode" FROM creators WHERE "creatorID" = $1`, id).Scan(&first, &last, &mode)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	page, err := s.ListOpenArticles(ctx, ListItemsOptions{Filters: filters, CreatorID: &id, SortField: "authorDate"})
	if err != nil {
		return nil, err
	}
	return &AuthorItemsPage{ID: id, Name: creatorDisplayName(first, last, mode), ArticlePage: *page}, nil
}
