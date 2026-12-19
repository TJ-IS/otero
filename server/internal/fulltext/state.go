package fulltext

import (
	"strings"
	"time"
)

func activeState(state string) bool {
	switch state {
	case "submitting", "pending", "running", "converting":
		return true
	default:
		return false
	}
}

func mapMinerUState(state string) string {
	switch state {
	case "", "waiting-file", "uploading":
		return "pending"
	default:
		return state
	}
}

func nowString() string {
	return time.Now().UTC().Format("2006-01-02 15:04:05")
}

func parseSubmittedAt(value *string) time.Time {
	if value == nil || strings.TrimSpace(*value) == "" {
		return time.Time{}
	}
	raw := strings.TrimSpace(*value)
	if !strings.Contains(raw, "T") {
		raw = strings.Replace(raw, " ", "T", 1)
	}
	zonePart := ""
	if len(raw) > 10 {
		zonePart = raw[10:]
	}
	if !strings.HasSuffix(raw, "Z") && !strings.Contains(zonePart, "+") && !strings.Contains(zonePart, "-") {
		raw += "Z"
	}
	parsed, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		return time.Time{}
	}
	return parsed
}

func stringPointer(value string) *string { return &value }

func clamp(value, low, high int) int {
	if value < low {
		return low
	}
	if value > high {
		return high
	}
	return value
}
