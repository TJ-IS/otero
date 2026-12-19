package metadata

import (
	"strings"
	"testing"

	"github.com/TJ-IS/otero-go/internal/fulltext"
	"github.com/TJ-IS/otero-go/internal/store"
)

func TestRepairRules(t *testing.T) {
	for raw, want := range map[string]string{
		"doi: 10.1234/test(1)":             "10.1234/test(1)",
		"10.1016/i,dss,2010.07.013":        "10.1016/j.dss.2010.07.013",
		"10.1016/i.im,2010.01.006":         "10.1016/j.im.2010.01.006",
		"https://doi.org/10.2307/20650324": "10.2307/20650324",
		"10.17705/1.jais.00540":            "10.17705/1jais.00540",
		"10.17005/1jais.00537":             "10.17705/1jais.00537",
	} {
		if got := RepairDOI(raw); got != want || RepairDOI(got) != want {
			t.Errorf("%q -> %q, want %q", raw, got, want)
		}
	}
	real := strings.Repeat("This paper develops a theory of online trust. ", 3)
	for _, tc := range []struct {
		name, old, value string
		change           bool
	}{
		{"abstractNote", "Research Article", real, true},
		{"abstractNote", "", real, false},
		{"abstractNote", real, "Spotlight", false},
		{"title", "JAIS Author Template", "Paper", true},
		{"title", "Computer-Based Monitoring", "Paper", false},
		{"date", "August 2006", "2006", true},
		{"date", "2013", "2016", true},
		{"date", "2013", "2014", false},
	} {
		if RepairField(tc.name, tc.old, tc.value) != tc.change {
			t.Errorf("unexpected decision for %+v", tc)
		}
	}
	if !BrokenAuthors([]store.Creator{{LastName: "Recker"}}) || !BrokenAuthors([]store.Creator{{FirstName: "and Jonathan", LastName: "Wareham"}}) || BrokenAuthors([]store.Creator{{FirstName: "Viswanath", LastName: "Venkatesh"}}) {
		t.Fatal("author replacement")
	}
}

func TestExtractAbstract(t *testing.T) {
	body := "This paper develops a methodology for analyzing and predicting the impact category of malicious code, particularly email worms. The current paper develops two frameworks to classify email worms based on their detrimental impact."
	blocks := []fulltext.Block{{Type: "text", Text: "Title"}, {Type: "text", Text: "Abstract"}, {Type: "text", Text: body}, {Type: "text", Text: "Keywords"}, {Type: "text", Text: "Email worms"}}
	for _, text := range []string{
		Abstract(blocks, "", ""),
		Abstract(nil, "## A B S T R A C T\n\n"+body+"\n## 1. Introduction", ""),
		Abstract(nil, "", "Article info Abstract "+body+" Keywords: results"),
		Abstract(nil, "Abstract This is too short.", "Abstract "+body+" © 2009 Elsevier B.V. All rights reserved."),
	} {
		if text != body {
			t.Errorf("extracted: %q", text)
		}
	}
	if got := Abstract(nil, "Abstract To cite this article: "+body, ""); got != "" {
		t.Errorf("accepted cover page %q", got)
	}
	if got := polishAbstract("This paper studies classi fi cation and signi fi cant effects."); got != "This paper studies classification and significant effects." {
		t.Error(got)
	}
}
