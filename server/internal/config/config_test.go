package config

import (
	"reflect"
	"testing"
)

func TestParseMineruTokens(t *testing.T) {
	got := parseMineruTokens(map[string]string{
		"OTERO_MINERU_TOKEN":    " tok-a ",
		"OTERO_MINERU_TOKENS":   "tok-b, tok-c;tok-a",
		"OTERO_MINERU_TOKEN_2":  `"tok-d"`,
		"OTERO_MINERU_TOKEN_10": "tok-e",
		"OTERO_MINERU_TOKEN_3":  "tok-f",
		"OTERO_MINERU_MODEL":    "vlm",
	})
	want := []string{"tok-a", "tok-b", "tok-c", "tok-d", "tok-f", "tok-e"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("tokens = %v, want %v", got, want)
	}
}

func TestParseMineruTokensIgnoresEmptyValues(t *testing.T) {
	if got := parseMineruTokens(map[string]string{}); len(got) != 0 {
		t.Fatalf("tokens = %v", got)
	}
	got := parseMineruTokens(map[string]string{
		"OTERO_MINERU_TOKEN":   "",
		"OTERO_MINERU_TOKENS":  "  , ; ",
		"OTERO_MINERU_TOKEN_2": `""`,
	})
	if len(got) != 0 {
		t.Fatalf("tokens = %v", got)
	}
}
