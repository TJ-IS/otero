package store

import (
	"net/url"
	"testing"
)

func TestRedactQuery(t *testing.T) {
	for _, test := range []struct {
		raw  string
		want string
	}{
		{"", ""},
		{"?source=reader", "source=reader"},
		{"sig=abc&source=reader", "sig=%5Bredacted%5D&source=reader"},
		{"signature=abc&token=def", "signature=%5Bredacted%5D&token=%5Bredacted%5D"},
		{"tokenish=keep&token=drop", "tokenish=keep&token=" + url.QueryEscape("["+"redacted"+"]")},
	} {
		if got := RedactQuery(test.raw); got != test.want {
			t.Errorf("RedactQuery(%q) = %q, want %q", test.raw, got, test.want)
		}
	}
}
