package httpapi

import "testing"

func TestValidFullTextAssetPath(t *testing.T) {
	for _, name := range []string{
		"full.md",
		"images/plot.png",
		"nested/content_list.json",
	} {
		if !validFullTextAssetPath(name) {
			t.Errorf("%q should be valid", name)
		}
	}
	for _, name := range []string{
		"",
		".",
		"../secret",
		"images/../secret",
		"/absolute",
		`images\plot.png`,
		"images//plot.png",
	} {
		if validFullTextAssetPath(name) {
			t.Errorf("%q should be rejected", name)
		}
	}
}
