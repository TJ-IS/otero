package httpapi

import (
	"testing"

	"github.com/TJ-IS/otero-go/internal/store"
)

func TestGraphIntegerParamMatchesAPIContract(t *testing.T) {
	for _, test := range []struct {
		name     string
		values   []string
		fallback int
		min      int
		max      int
		want     int
		present  bool
		failure  string
	}{
		{"missing", nil, 3, 1, 1000, 3, false, ""},
		{"empty", []string{""}, 3, 1, 1000, 3, false, ""},
		{"valid", []string{"7"}, 3, 1, 1000, 7, true, ""},
		{"repeated", []string{"1", "2"}, 3, 1, 1000, 0, true, "minPapers must be an integer"},
		{"negative", []string{"-1"}, 3, 1, 1000, 0, true, "minPapers must be an integer"},
		{"fraction", []string{"1.5"}, 3, 1, 1000, 0, true, "minPapers must be an integer"},
		{"too low", []string{"0"}, 3, 1, 1000, 0, true, "minPapers must be between 1 and 1000"},
		{"too high", []string{"1001"}, 3, 1, 1000, 0, true, "minPapers must be between 1 and 1000"},
	} {
		t.Run(test.name, func(t *testing.T) {
			values := map[string][]string{}
			if test.values != nil {
				values["minPapers"] = test.values
			}
			got, present, failure := graphIntegerParam(values, "minPapers", test.fallback, test.min, test.max)
			if got != test.want || present != test.present || failure != test.failure {
				t.Fatalf("got (%d, %v, %q), want (%d, %v, %q)", got, present, failure, test.want, test.present, test.failure)
			}
		})
	}
}

func TestScopeJournalFilterIsExact(t *testing.T) {
	scope := store.Scope{Journals: []store.Journal{{Name: "MIS Quarterly"}}}
	if !scope.Contains("MIS Quarterly") {
		t.Fatal("expected MIS Quarterly to be accepted")
	}
	if scope.Contains("mis quarterly") || scope.Contains("Other Journal") {
		t.Fatal("journal filter must be exact")
	}
}
