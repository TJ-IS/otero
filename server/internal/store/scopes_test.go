package store

import (
	"context"
	"os"
	"slices"
	"testing"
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
	db, err := New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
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
			_, err = db.GetItemTypeDistribution(ctx)
			check(err)
			_, err = db.GetPublicationYearHistogram(ctx)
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
