package store

import (
	"context"
	"os"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"
)

func TestScopeMembership(t *testing.T) {
	scope := &Scope{Code: "ft50", Journals: []Journal{
		{ID: 1, Name: "MIS Quarterly"},
		{ID: 2, Name: "Accounting, Organizations and Society"},
	}}
	f, err := scope.ParseFilters(map[string]string{"journals": "Accounting, Organizations and Society, MIS Quarterly"})
	if err != nil || !slices.Equal(f.Journals, []string{scope.Journals[1].Name, scope.Journals[0].Name}) {
		t.Fatalf("parsed journals = %v, error = %v", f.Journals, err)
	}
	if _, err := scope.ParseFilters(map[string]string{"journal": "Other Journal"}); err == nil {
		t.Fatal("accepted a journal outside the selected list")
	}
	item := ItemJSON{ItemType: "journalArticle", Fields: NewOrderedObject(), JournalID: 1}
	scope.Editor = true
	ctx := WithScope(context.Background(), scope)
	if InternalItemVisible(ctx, &item, false) || !InternalItemVisible(ctx, &item, true) {
		t.Fatal("DOI-less article visibility must depend on the caller's role")
	}
	item.JournalID = 3
	item.Fields.Set("DOI", "10.1234/example")
	if InternalItemVisible(ctx, &item, true) || InternalItemVisible(ctx, &item, false) {
		t.Fatal("editor and public reads must both respect the requested list")
	}
	scope.Code = "maintenance"
	scope.Editor = false
	if scope.Maintenance() {
		t.Fatal("maintenance requires editor privileges")
	}
}

// Read-only integration check against a migrated test database.
func TestScopeQueries(t *testing.T) {
	dsn := os.Getenv("OTERO_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set OTERO_TEST_DATABASE_URL to run database checks")
	}
	ctx := t.Context()
	st, err := New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	// Other integration packages create and remove articles in this database.
	// Compare the counts and the individual rows on a single MVCC snapshot.
	tx, err := st.Pool().BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	db := &Store{pool: tx, connections: st.Pool()}
	scopes, err := db.Scopes(ctx, "")
	if err != nil {
		t.Fatal(err)
	}
	for _, scope := range scopes {
		t.Run(scope.Code, func(t *testing.T) {
			ctx := WithScope(ctx, scope)
			scope.Resources = true
			check := func(err error) {
				t.Helper()
				if err != nil {
					t.Fatal(err)
				}
			}
			overview, err := db.GetInternalOverviewStats(ctx)
			check(err)
			opts := ListItemsOptions{Filters: Filters{PageSize: 2}, RequireDOIForArticles: true, TopLevelOnly: true}
			page, err := db.ListInternalItems(ctx, opts)
			check(err)
			keys, err := db.ListInternalItemKeys(ctx, opts)
			check(err)
			journals, err := db.GetJournalBreakdown(ctx)
			check(err)
			count := 0
			for _, j := range journals {
				count += j.ItemCount
			}
			if len(journals) != scope.JournalCount || count != overview.TotalItems || page.Total != count || len(keys) != count {
				t.Fatalf("journal sum %d, overview %d, list %d, keys %d", count, overview.TotalItems, page.Total, len(keys))
			}
			for _, item := range page.Items {
				if item.Resources == nil || !scope.Contains(item.Resources.Journal) {
					t.Fatalf("missing or out-of-scope resource info on %s", item.Key)
				}
			}
			for _, search := range []string{"", "Parity"} {
				query := opts
				query.Search = search
				full, err := db.ListInternalItems(ctx, query)
				check(err)
				query.LibraryRows = true
				compact, err := db.ListInternalItems(ctx, query)
				check(err)
				if compact.Total != full.Total || len(compact.Items) != len(full.Items) {
					t.Fatalf("library projection changed result count for %q", search)
				}
				for i, row := range compact.Items {
					original := full.Items[i]
					if row.Key != original.Key || row.SearchMatch != nil || row.Resources == nil ||
						*row.Resources != *original.Resources || !slices.Equal(row.Creators, original.Creators) {
						t.Fatalf("wrong library row for %q at position %d", search, i)
					}
					for _, field := range []string{"title", "date", "publicationTitle", "proceedingsTitle"} {
						got, present := row.Fields.Get(field)
						want, exists := original.Fields.Get(field)
						if got != want || present != exists {
							t.Fatalf("library row %s changed %s", row.Key, field)
						}
						row.Fields.Delete(field)
					}
					if row.Fields.Len() != 0 {
						t.Fatalf("unexpected fields in library row: %v", row.Fields.Keys())
					}
				}
			}
			counts := overview.ResourceCounts
			if counts.Both+counts.PDFOnly != overview.WithPdf || counts.Both+counts.FullTextOnly != overview.WithMarkdown ||
				counts.Both+counts.PDFOnly+counts.FullTextOnly+counts.Neither != count {
				t.Fatalf("inconsistent overview: %+v", overview)
			}
			timeline, err := db.GetPublicationYearHistogram(ctx)
			check(err)
			dated := 0
			for _, point := range timeline.Years {
				dated += point.Count
			}
			if dated+timeline.MissingYear+timeline.InvalidYear != count {
				t.Fatalf("timeline excludes items: %d dated, %d missing, %d invalid, %d total", dated, timeline.MissingYear, timeline.InvalidYear, count)
			}
			facets, err := db.GetOpenFacets(ctx, Filters{})
			check(err)
			want := Availability{WithDoi: overview.WithDoi, WithPdf: overview.WithPdf, WithMarkdown: overview.WithMarkdown}
			if facets.Availability != want {
				t.Fatalf("facet availability = %+v, overview = %+v", facets.Availability, want)
			}
			if facets.MissingYear != timeline.MissingYear || facets.InvalidYear != timeline.InvalidYear ||
				!slices.EqualFunc(facets.Years, timeline.Years, func(f YearValue, y YearCount) bool {
					return f.Value == y.Year && f.Count == y.Count
				}) {
				t.Fatalf("year facets disagree with the timeline for %s", scope.Code)
			}
			for _, query := range []struct {
				filters Filters
				total   int
			}{
				{Filters{HasPDF: "1", HasFullText: "1"}, counts.Both},
				{Filters{HasPDF: "true", HasFullText: "false"}, counts.PDFOnly},
				{Filters{HasPDF: "false", HasFullText: "true"}, counts.FullTextOnly},
				{Filters{HasPDF: "0", HasFullText: "0"}, counts.Neither},
				{Filters{YearStatus: "missing"}, timeline.MissingYear},
				{Filters{YearStatus: "invalid"}, timeline.InvalidYear},
			} {
				opts.Filters = query.filters
				opts.Filters.PageSize = 2
				filtered, err := db.ListInternalItems(ctx, opts)
				check(err)
				keys, err := db.ListInternalItemKeys(ctx, opts)
				check(err)
				if filtered.Total != query.total || len(keys) != query.total {
					t.Fatalf("filters %+v: got %d items, %d keys, expected %d", query.filters, filtered.Total, len(keys), query.total)
				}
			}
			_, err = db.GetItemTypeDistribution(ctx)
			check(err)
			_, err = db.GetFullTextStatusCounts(ctx)
			check(err)
			_, err = db.GetIngestionActivity(ctx)
			check(err)
			_, err = db.AllItemDois(ctx)
			check(err)
			analytics, err := db.GetAuthorAnalytics(ctx, 5, 3)
			check(err)
			if len(analytics.JournalCores) != scope.JournalCount {
				t.Fatalf("got %d journal cores", len(analytics.JournalCores))
			}
			_, err = db.GetCoauthorGraph(ctx, CoauthorGraphOptions{
				MinPapers: 3, MinCollaborations: 1, MaxNodes: 20, RequireDOIForArticles: true,
			})
			check(err)
		})
	}
}

func TestDoiReportSearchAndPagination(t *testing.T) {
	ctx := WithScope(t.Context(), &Scope{Code: "ais", Journals: []Journal{{Name: "Journal of Information Technology"}}})
	targets := []string{"10.1234/extra-b", "10.1234/extra-a", "10.1057/jit.2017.1", "10.1234/collected"}
	report := buildDoiReport(ctx, targets, map[string]libraryDoiMeta{"10.1234/collected": {}, "10.1234/outside": {}})
	if report.Coverage.TargetOnly != 3 || report.Coverage.CollectedOnly != 1 ||
		report.Breakdown.CollectedTotal != 1 || report.Breakdown.Unattributed.Missing != 2 {
		t.Fatalf("coverage = %+v, breakdown = %+v", report.Coverage, report.Breakdown)
	}
	page := report.Missing("未识别", "", " Extra ", 1, 1)
	if page.Total != 2 || !slices.Equal(page.DOIs, []string{"10.1234/extra-b"}) {
		t.Fatalf("page = %+v", page)
	}
	page.DOIs[0] = ""
	if all := report.Missing("", "", "", 0, 0); !slices.Equal(all.DOIs, []string{"10.1057/jit.2017.1", "10.1234/extra-a", "10.1234/extra-b"}) {
		t.Fatalf("all DOIs = %+v", all)
	}
}
