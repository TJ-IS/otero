package store

import (
	"os"
	"slices"
	"strings"
	"testing"
)

func TestSearchSettings(t *testing.T) {
	for _, setting := range []struct{ name, value string }{
		{"OTERO_SEARCH_PIPELINE", "unknown"},
		{"OTERO_PG_RANDOM_PAGE_COST", "-1"},
		{"OTERO_PG_RANDOM_PAGE_COST", "NaN"},
	} {
		t.Run(setting.value, func(t *testing.T) {
			t.Setenv(setting.name, setting.value)
			if _, err := New(t.Context(), "postgres://localhost/test"); err == nil || !strings.Contains(err.Error(), setting.name) {
				t.Fatalf("expected %s validation, got %v", setting.name, err)
			}
		})
	}
}

func TestSearchPipeline(t *testing.T) {
	dsn := os.Getenv("OTERO_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	ctx := t.Context()
	t.Setenv("OTERO_SEARCH_PIPELINE", "staged")
	t.Setenv("OTERO_PG_RANDOM_PAGE_COST", "1.25")
	db, err := New(ctx, dsn)
	check(err)
	defer db.Close()
	for range 2 {
		var cost string
		check(db.pool.QueryRow(ctx, "SHOW random_page_cost").Scan(&cost))
		if cost != "1.25" {
			t.Fatalf("unexpected cost after connect: %s", cost)
		}
		db.Pool().Reset()
	}
	tx, err := db.pool.Begin(ctx)
	check(err)
	defer tx.Rollback(ctx)
	s := &Store{pool: tx, connections: db.Pool(), legacySearch: db.legacySearch}
	scopes, err := s.Scopes(ctx, "all")
	check(err)
	ctx = WithScope(ctx, scopes[0])
	journal := scopes[0].Journals[0].Name
	const term = "zxqsearchpipeline"
	const doi = "10.9999/zxqsearchpipeline"
	create := func(title, abstract, identifier, body string, creators ...CreatorInput) *ItemJSON {
		t.Helper()
		fields := NewOrderedObject()
		fields.Set("title", title)
		fields.Set("publicationTitle", journal)
		fields.Set("date", "2024")
		if identifier != "" {
			fields.Set("DOI", identifier)
		}
		if abstract != "" {
			fields.Set("abstractNote", abstract)
		}
		item, err := s.CreateItem(ctx, ItemMutation{ItemType: "journalArticle", Fields: fields, Creators: creators})
		check(err)
		if body != "" {
			_, err = tx.Exec(ctx, `INSERT INTO "itemFullText" ("itemID",state,"plainText",tsv)
				VALUES ($1, 'done', $2, to_tsvector('simple',$2))`, item.ID, body)
			check(err)
		}
		return item
	}
	exact := create(strings.ToUpper(term), "", "10.9999/exact", term)
	partial := create(term+"   study", "", "10.9999/partial", "")
	last := term
	author := create("Author", "", "10.9999/name", "", CreatorInput{LastName: &last, CreatorType: "author"})
	abstract := create("Summary", term, "10.9999/summary", "")
	older := create("Identifier", "", "https://doi.org/"+doi, "")
	newer := create("Duplicate", "", doi, "")
	strong := create("Repeated", "", "10.9999/body", strings.Repeat(term+" ", 5))
	weak := create("Once", "", "10.9999/once", "The only occurrence of "+term+".")
	create(term, "", "", "")
	deleted := create(term, "", "10.9999/deleted", "")
	child := create(term, "", "10.9999/child", "")
	_, err = tx.Exec(ctx, `UPDATE items SET deleted=1 WHERE "itemID"=$1`, deleted.ID)
	check(err)
	_, err = tx.Exec(ctx, `UPDATE items SET "parentItemID"=$1 WHERE "itemID"=$2`, exact.ID, child.ID)
	check(err)

	opts := ListItemsOptions{Search: term, RequireDOIForArticles: true, TopLevelOnly: true}
	want := []string{exact.Key, partial.Key, author.Key, abstract.Key, newer.Key, older.Key, strong.Key, weak.Key}
	for _, size := range []int{1, 2, 3, 5, 20} {
		var keys []string
		pages := (len(want) + size - 1) / size
		for page := 1; page <= pages+1; page++ {
			opts.Filters = Filters{Page: page, PageSize: size}
			result, err := s.ListOpenArticles(ctx, opts)
			check(err)
			if result.Total != len(want) || result.TotalPages != pages || len(result.Items) > size {
				t.Fatalf("incorrect pagination for page %d size %d: %+v", page, size, result)
			}
			for _, it := range result.Items {
				keys = append(keys, it.Key)
				switch it.Key {
				case exact.Key:
					if it.SearchMatch == nil || !it.FulltextHit || it.FulltextSnippet != nil {
						t.Fatalf("incorrect mixed match: %+v", it.SearchMatch)
					}
				case strong.Key, weak.Key:
					if it.SearchMatch == nil || !it.FulltextHit || it.FulltextSnippet == nil || !strings.Contains(*it.FulltextSnippet, term) {
						t.Fatalf("missing body excerpt: %+v", it.SearchMatch)
					}
				default:
					if it.SearchMatch != nil {
						t.Fatalf("unexpected excerpt: %+v", it.SearchMatch)
					}
				}
			}
		}
		if !slices.Equal(keys, want) {
			t.Fatalf("page size %d: got %v, want %v", size, keys, want)
		}
	}
	lookup, err := s.GetItemByDoi(ctx, "https://dx.doi.org/"+strings.ToUpper(doi)+".")
	check(err)
	if lookup.Key != newer.Key {
		t.Fatalf("DOI resolved to %s instead of %s", lookup.Key, newer.Key)
	}
	for q, key := range map[string]string{term + " study": partial.Key, "https://dx.doi.org/" + doi: newer.Key} {
		result, err := s.ListOpenArticles(ctx, ListItemsOptions{Search: q})
		check(err)
		if len(result.Items) == 0 || result.Items[0].Key != key {
			t.Fatalf("wrong top result for %q: %+v", q, result)
		}
	}
	year := 2024
	opts.Filters = Filters{Q: term, HasFullText: "1", Journal: journal, YearFrom: &year, YearTo: &year}
	keys, err := s.ListInternalItemKeys(ctx, opts)
	check(err)
	facets, err := s.GetOpenFacets(ctx, opts.Filters)
	check(err)
	timeline, err := s.GetOpenTimeline(ctx, opts.Filters)
	check(err)
	if len(keys) != 3 || facets.Availability.WithDoi != 3 || !slices.Equal(timeline.Years, []YearCount{{Year: 2024, Count: 3}}) {
		t.Fatalf("mismatched keys %v, facets %+v, timeline %+v", keys, facets, timeline)
	}

	s.legacySearch = true
	legacy, err := s.ListOpenArticles(ctx, opts)
	check(err)
	if legacy.Total != 3 || legacy.Items[0].Key != strong.Key || legacy.Items[0].FulltextSnippet == nil {
		t.Fatalf("unexpected legacy ranking: %+v", legacy)
	}
	s.legacySearch = false

	// Cross the batch boundary, with enough matches for a third page.
	_, err = tx.Exec(ctx, `WITH copies AS (
		INSERT INTO items ("itemTypeID", key, journal_id)
		SELECT i."itemTypeID", 'search-copy-' || n, i.journal_id
		FROM items i, generate_series(1,400) n WHERE i."itemID"=$1 RETURNING "itemID"
	)
	INSERT INTO "itemData" ("itemID","fieldID","valueID")
	SELECT c."itemID", d."fieldID", d."valueID" FROM copies c, "itemData" d WHERE d."itemID"=$1`, partial.ID)
	check(err)
	opts.Filters = Filters{Page: 3, PageSize: 1}
	opts.Search = term + " study"
	content, count, err := s.ExportItems(ctx, opts, "ris")
	check(err)
	if count != 401 || strings.Count(content, "TY  - JOUR") != 401 {
		t.Fatalf("incomplete export: got %d records", count)
	}
}
