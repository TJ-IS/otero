package httpapi

import (
	"reflect"
	"testing"
)

func TestOrderMappedFieldsMatchesNodeInsertionOrder(t *testing.T) {
	tests := []struct {
		source string
		want   []string
	}{
		{
			"crossref",
			[]string{
				"title", "publicationTitle", "volume", "issue", "pages", "date",
				"DOI", "ISSN", "url", "language", "publisher", "abstractNote",
			},
		},
		{"arxiv", []string{"title", "abstractNote", "date", "DOI", "url", "repository", "extra"}},
		{
			"openlibrary",
			[]string{
				"title", "publisher", "place", "date", "numPages", "url",
				"abstractNote", "ISBN",
			},
		},
		{"fallback", []string{"title", "date", "DOI", "abstractNote"}},
	}
	for _, test := range tests {
		values := map[string]string{}
		for _, name := range test.want {
			values[name] = name + "-value"
		}
		got := orderMappedFields(test.source, values).Keys()
		if !reflect.DeepEqual(got, test.want) {
			t.Errorf("%s order = %v, want %v", test.source, got, test.want)
		}
	}

	fields := orderMappedFields("fallback", map[string]string{"DOI": "10.1/x"})
	if got := fields.Keys(); !reflect.DeepEqual(got, []string{"DOI"}) {
		t.Fatalf("empty fields were not skipped: %v", got)
	}
}
