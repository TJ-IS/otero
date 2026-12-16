package store

import (
	"context"
	"fmt"
	"slices"
	"strings"
)

// Scope is a snapshot of a single edition, resolved once for a request.
// Public endpoints never set Editor, even for authenticated callers.
type Scope struct {
	Resources    bool      `json:"-"`
	Code         string    `json:"code"`
	Name         string    `json:"name"`
	Version      string    `json:"version"`
	Source       string    `json:"source,omitempty"`
	JournalCount int       `json:"journalCount"`
	Journals     []Journal `json:"journals"`
	Editor       bool      `json:"-"`
}

type Journal struct {
	ID        int    `json:"-"`
	Name      string `json:"name"`
	Abbr      string `json:"abbr"`
	Publisher string `json:"publisher"`
	Homepage  string `json:"homepage,omitempty"`
}

type scopeKey struct{}

func WithScope(ctx context.Context, scope *Scope) context.Context {
	return context.WithValue(ctx, scopeKey{}, scope)
}

func CurrentScope(ctx context.Context) *Scope {
	scope, _ := ctx.Value(scopeKey{}).(*Scope)
	if scope == nil {
		return &Scope{Code: "ais"}
	}
	return scope
}

func (scope *Scope) Contains(name string) bool {
	return slices.ContainsFunc(scope.Journals, func(j Journal) bool { return j.Name == name })
}

func (scope *Scope) Names() []string {
	names := make([]string, 0, len(scope.Journals))
	for _, j := range scope.Journals {
		names = append(names, j.Name)
	}
	return names
}

func (scope *Scope) Maintenance() bool { return scope.Editor && scope.Code == "maintenance" }

// Query the small authority tables in one snapshot. List order is stable even
// on v10 installations whose members predate the position column.
func (s *Store) Scopes(ctx context.Context, code string) ([]*Scope, error) {
	rows, err := s.pool.Query(ctx, `SELECT m.scope,m.name,m.label,coalesce(m.source_url,''),j.journal_id,j.title,
   coalesce(j.title_short,''),coalesce(j.publisher,''),coalesce(j.homepage_url,'')
   FROM catalog_members m JOIN journals j USING(journal_id)
   WHERE $1 IN ('','all','maintenance') OR m.scope=$1
   ORDER BY CASE m.scope WHEN 'ais' THEN 0 WHEN 'utd24' THEN 1 WHEN 'ft50' THEN 2 ELSE 3 END,
   m.scope,m.position NULLS LAST,j.journal_id`, code)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []*Scope{}
	union := &Scope{Code: "all", Name: "All journals"}
	seen := map[int]bool{}
	versions := []string{}
	var list *Scope
	for rows.Next() {
		var key, name, label, source string
		var j Journal
		if err := rows.Scan(&key, &name, &label, &source, &j.ID, &j.Name, &j.Abbr, &j.Publisher, &j.Homepage); err != nil {
			return nil, err
		}
		if list == nil || list.Code != key {
			list = &Scope{Code: key, Name: name, Version: label, Source: source}
			result = append(result, list)
			versions = append(versions, key+"@"+label)
		}
		list.Journals = append(list.Journals, j)
		list.JournalCount++
		if !seen[j.ID] {
			seen[j.ID] = true
			union.Journals = append(union.Journals, j)
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(result) == 0 {
		return nil, badRequest("unknown scope: %s", code)
	}
	union.JournalCount = len(seen)
	union.Version = strings.Join(versions, ",")
	switch code {
	case "":
		return append(result, union), nil
	case "maintenance", "all":
		union.Code = code
		return []*Scope{union}, nil
	default:
		return result, nil
	}
}

// Use one indexable predicate for browse, export, statistics and key lookup.
// Membership is checked before local filters, even for editors.
func journalPredicate(ctx context.Context, p *queryParams, f Filters) string {
	scope := CurrentScope(ctx)
	if scope.Maintenance() && f.Journal == "" && len(f.Journals) == 0 {
		return "TRUE"
	}
	ids := make([]int, 0, len(scope.Journals))
	for _, j := range scope.Journals {
		if f.Journal != "" && f.Journal != Unfiled && f.Journal != j.Name {
			continue
		}
		if len(f.Journals) > 0 && !slices.Contains(f.Journals, j.Name) {
			continue
		}
		ids = append(ids, j.ID)
	}
	if f.Journal == Unfiled {
		if !scope.Maintenance() {
			return "FALSE"
		}
		return fmt.Sprintf("(i.journal_id IS NULL OR i.journal_id <> ALL(%s::int[]))", p.add(ids))
	}
	return fmt.Sprintf("i.journal_id = ANY(%s::int[])", p.add(ids))
}

func visiblePredicate(ctx context.Context, p *queryParams) string {
	predicate := journalPredicate(ctx, p, Filters{}) + ` AND i.deleted=0 AND i."parentItemID" IS NULL`
	if CurrentScope(ctx).Editor {
		return predicate
	}
	return predicate + ` AND (i."itemTypeID" <> (SELECT "itemTypeID" FROM "itemTypes" WHERE "typeName"='journalArticle')
 OR EXISTS(SELECT FROM "itemData" d JOIN fields f USING("fieldID") JOIN "itemDataValues" v USING("valueID")
 WHERE d."itemID"=i."itemID" AND f."fieldName"='DOI' AND btrim(v.value)<>''))`
}

// ItemResources describes availability without returning attachment paths or signed URLs.
type ItemResources struct {
	Journal  string `json:"journal,omitempty"`
	PDF      bool   `json:"pdf"`
	FullText bool   `json:"fullText"`
}

func (s *Store) loadResources(ctx context.Context, items []ItemJSON) error {
	if len(items) == 0 || !CurrentScope(ctx).Resources {
		return nil
	}
	ids := make([]int, len(items))
	for index, item := range items {
		ids[index] = item.ID
	}
	rows, err := s.pool.Query(ctx, `SELECT coalesce(j.title,''),
   EXISTS (SELECT FROM "itemAttachments" a WHERE a."parentItemID"=i."itemID" AND a.path IS NOT NULL
     AND (lower(a."contentType") LIKE '%pdf%' OR lower(a.path) LIKE '%.pdf')),
   EXISTS (SELECT FROM "itemFullText" f WHERE f."itemID"=i."itemID" AND f.state='done')
   FROM unnest($1::int[]) WITH ORDINALITY AS requested(id,ord)
   LEFT JOIN items i ON i."itemID"=requested.id LEFT JOIN journals j USING(journal_id) ORDER BY ord`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	for index := 0; rows.Next(); index++ {
		var result ItemResources
		if err := rows.Scan(&result.Journal, &result.PDF, &result.FullText); err != nil {
			return err
		}
		items[index].Resources = &result
	}
	return rows.Err()
}

func (s *Store) LoadItemResources(ctx context.Context, item *ItemJSON) error {
	result := []ItemJSON{*item}
	if err := s.loadResources(ctx, result); err != nil {
		return err
	}
	item.Resources = result[0].Resources
	return nil
}
