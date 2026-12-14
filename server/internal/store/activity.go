package store

import (
	"context"
	"strings"
)

// ActivityInput mirrors insertActivityLog(). Zero values are stored as NULL.
type ActivityInput struct {
	AccountID  int
	Address    string
	IP         string
	UserAgent  string
	Method     string
	Path       string
	Query      string
	StatusCode int
	DurationMS int
	Action     string
	Meta       map[string]any
}

// RecordActivity inserts a best-effort activity row.
func (s *Store) RecordActivity(ctx context.Context, in ActivityInput) error {
	if in.Action == "" {
		return nil
	}
	nullableInt := func(v int) any {
		if v == 0 {
			return nil
		}
		return v
	}
	clip := func(v string, n int) any {
		if v == "" {
			return nil
		}
		if len(v) > n {
			v = v[:n]
		}
		return v
	}
	var accountID any
	if in.AccountID != 0 {
		accountID = in.AccountID
	}
	_, err := s.pool.Exec(ctx, `
      INSERT INTO "activityLogs" (
        "createdAt", "accountID", address, ip, "userAgent",
        method, path, query, "statusCode", "durationMs", action, meta
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
		nowUTC(), accountID, clip(in.Address, 256), clip(in.IP, 128),
		clip(in.UserAgent, 400), clip(in.Method, 16), clip(in.Path, 500),
		RedactQuery(in.Query), nullableInt(in.StatusCode), nullableInt(in.DurationMS),
		strings.TrimSpace(in.Action)[:min(len(strings.TrimSpace(in.Action)), 80)], in.Meta)
	return err
}

// RedactQuery removes signed-URL secrets before persisting a URL.
func RedactQuery(raw string) string {
	if raw == "" {
		return ""
	}
	raw = strings.TrimPrefix(raw, "?")
	parts := strings.Split(raw, "&")
	for i, part := range parts {
		key := part
		if j := strings.IndexByte(part, '='); j >= 0 {
			key = part[:j]
		}
		switch key {
		case "sig", "signature", "token":
			parts[i] = key + "=%5Bredacted%5D"
		}
	}
	out := strings.Join(parts, "&")
	if len(out) > 500 {
		out = out[:500] + "…"
	}
	return out
}
