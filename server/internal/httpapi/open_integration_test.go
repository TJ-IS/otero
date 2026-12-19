package httpapi

import (
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestOpenReadContract(t *testing.T) {
	db := integrationStore(t)
	ctx := integrationContext(t)
	_, objects := integrationServer(t, db)
	handler := New(db, slog.New(slog.DiscardHandler), Options{Objects: objects})
	seed := func(journal, doi string) string {
		return createIntegrationItem(t, ctx, db, "journalArticle", map[string]string{
			"title": "Regression fixture", "date": "2021", "publicationTitle": journal, "DOI": doi,
		}).Key
	}
	visible := seed("MIS Quarterly", "10.9999/otero-visible")
	hidden := seed("MIS Quarterly", "")
	outside := seed("Management Science", "10.9999/otero-utd")
	deleted := seed("MIS Quarterly", "10.9999/otero-deleted")
	if err := db.DeleteItem(ctx, deleted, false); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		path     string
		code     int
		contains string
	}{
		{"/items/" + visible, 200, "Regression fixture"},
		{"/items/by-doi?doi=10.9999%2Fotero-visible", 200, visible},
		{"/items/" + hidden + "?scope=all", 404, ""},
		{"/items/" + outside, 404, ""},
		{"/items/" + outside + "?scope=utd24", 200, outside},
		{"/items/" + deleted + "?scope=all", 404, ""},
		{"/items/" + visible + "/markdown", 404, ""},
		{"/items/" + visible + "/pdf-url", 404, ""},
		{"/items/" + visible + "/export?format=bibtex", 200, "@article"},
		{"/articles/export?format=ris&q=otero-visible", 200, "TY  -"},
		{"/articles?searchIn=title", 400, "searchIn"},
		{"/articles?journal=a&journals=b", 400, "journal"},
		{"/articles?scope=unknown", 400, "scope"},
		{"/articles?q=Regression&view=compact&resources=1", 200, visible},
		{"/facets?q=Regression", 200, "MIS Quarterly"},
		{"/stats/timeline?q=Regression", 200, "2021"},
	} {
		t.Run(tc.path, func(t *testing.T) {
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/open/v1"+tc.path, nil))
			if w.Code != tc.code || !strings.Contains(w.Body.String(), tc.contains) {
				t.Fatalf("got %d %.400s", w.Code, w.Body.String())
			}
		})
	}
}
