package fulltext

import "testing"

func TestMarkdownToPlain(t *testing.T) {
	input := "# Title\n\nSome **bold** [link](https://example.test) ![img](images/a.png)\n" +
		"`code` <b>tag</b> \x00\n```js\nsecret()\n```\n"
	want := "Title Some bold link code tag"
	if got := MarkdownToPlain(input); got != want {
		t.Fatalf("plain = %q, want %q", got, want)
	}
}

func TestMapMinerUState(t *testing.T) {
	for input, want := range map[string]string{
		"":             "pending",
		"waiting-file": "pending",
		"uploading":    "pending",
		"running":      "running",
		"converting":   "converting",
		"done":         "done",
	} {
		if got := mapMinerUState(input); got != want {
			t.Errorf("mapMinerUState(%q) = %q, want %q", input, got, want)
		}
	}
}

func TestParseSubmittedAt(t *testing.T) {
	for _, raw := range []string{"2026-12-11 10:00:00", "2026-12-11T10:00:00Z", "2026-12-11T18:00:00+08:00"} {
		value := raw
		parsed := parseSubmittedAt(&value)
		if parsed.IsZero() {
			t.Errorf("%q did not parse", raw)
		}
	}
	if !parseSubmittedAt(nil).IsZero() {
		t.Fatal("nil timestamp should be zero")
	}
	bad := "not-a-time"
	if !parseSubmittedAt(&bad).IsZero() {
		t.Fatal("invalid timestamp should be zero")
	}
}
