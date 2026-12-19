package llm

import (
	"testing"

	"github.com/TJ-IS/otero-go/internal/store"
)

func TestConstrainCalibrationFieldsEnforcesDOIAndWhitelistRules(t *testing.T) {
	allowed := map[string]bool{
		"publicationTitle": true,
		"title":            true,
	}
	allowedTitles := map[string]bool{
		store.Unfiled:              true,
		"Information & Management": true,
	}
	raw := []any{
		map[string]any{
			"field": "publicationTitle", "current": "", "suggested": "Information & Management",
			"status": "missing", "reason": "页眉可见期刊名。",
		},
		map[string]any{
			"field": "title", "current": "Old", "suggested": "New",
			"status": "incorrect",
		},
		map[string]any{
			"field": "notAllowed", "current": "", "suggested": "x", "status": "missing",
		},
	}

	fields := constrainCalibrationFields(raw, allowed, allowedTitles, true)
	if len(fields) != 2 {
		t.Fatalf("field count = %d, want 2", len(fields))
	}
	publicationTitle := fields[0]
	if publicationTitle["suggested"] != store.Unfiled || publicationTitle["status"] != "incorrect" {
		t.Fatalf("DOI-missing publicationTitle = %+v", publicationTitle)
	}
	if fields[1]["suggested"] != "New" {
		t.Fatalf("title was modified: %+v", fields[1])
	}

	withDOI := constrainCalibrationFields([]any{
		map[string]any{
			"field": "publicationTitle", "current": "", "suggested": "Information & Management",
			"status": "missing",
		},
	}, allowed, allowedTitles, false)
	if withDOI[0]["suggested"] != "Information & Management" {
		t.Fatalf("publicationTitle changed when DOI exists: %+v", withDOI[0])
	}
}
