package store

import (
	"fmt"
	"strconv"
	"strings"
)

// UnfiledName is the virtual bucket that the open API refuses to filter by.
const UnfiledName = "待归档"

// FilterError is a 400-class problem detected while parsing query params.
type FilterError struct {
	Status  int
	Message string
}

func (e *FilterError) Error() string { return e.Message }

func badRequest(format string, args ...any) *FilterError {
	return &FilterError{Status: 400, Message: fmt.Sprintf(format, args...)}
}

// Filters mirrors the JS parseOpenFilters() return value.
type Filters struct {
	HasPDF, HasFullText, YearStatus string
	Journal                         string   // single journal, empty when unset
	Journals                        []string // multi journal, nil when unset
	YearFrom                        *int
	YearTo                          *int
	Type                            string
	Page                            int
	PageSize                        int
	// Q is the trimmed free-text query shared by articles, facets and timeline.
	Q string
}

// parsePositiveInt replicates JS parseInt semantics: "12abc" -> 12, "abc" -> error.
func parsePositiveInt(raw string) (int, bool) {
	if raw == "" {
		return 0, false
	}
	// JS parseInt skips leading whitespace and accepts an optional sign.
	s := strings.TrimLeft(raw, " \t\n\r")
	end := 0
	if end < len(s) && (s[end] == '+' || s[end] == '-') {
		end++
	}
	start := end
	for end < len(s) && s[end] >= '0' && s[end] <= '9' {
		end++
	}
	if end == start {
		return 0, false
	}
	n, err := strconv.Atoi(s[:end])
	if err != nil {
		return 0, false
	}
	return n, true
}

// ParseFilters reproduces parseOpenFilters() from openApiService.js.
//
// query is the already-decoded query string map.
func (scope *Scope) ParseFilters(query map[string]string) (Filters, error) {
	f := Filters{Page: 1, PageSize: 20, HasPDF: query["hasPdf"], HasFullText: query["hasFullText"], YearStatus: query["yearStatus"]}

	journalRaw := strings.TrimSpace(query["journal"])
	journalsRaw := strings.TrimSpace(query["journals"])

	if journalRaw != "" && journalsRaw != "" {
		return f, badRequest("use either journal or journals, not both")
	}

	if journalRaw != "" {
		if journalRaw == UnfiledName {
			return f, badRequest(`journal "待归档" is not available on the open API`)
		}
		if !scope.Contains(journalRaw) {
			return f, badRequest("unknown journal: %s", journalRaw)
		}
		f.Journal = journalRaw
	} else if journalsRaw != "" {
		// A canonical title may itself contain a comma. Consume the longest
		// matching title before treating the next comma as a separator.
		for rest := strings.Trim(journalsRaw, ", "); rest != ""; {
			match := ""
			for _, j := range scope.Journals {
				suffix, ok := strings.CutPrefix(rest, j.Name)
				suffix = strings.TrimSpace(suffix)
				if ok && len(j.Name) > len(match) && (suffix == "" || strings.HasPrefix(suffix, ",")) {
					match = j.Name
				}
			}
			if match == "" {
				name, _, _ := strings.Cut(rest, ",")
				return f, badRequest("unknown journal: %s", strings.TrimSpace(name))
			}
			f.Journals = append(f.Journals, match)
			rest = strings.Trim(rest[len(match):], ", \t\r\n")
		}
		if len(f.Journals) == 0 {
			return f, badRequest("journals must list at least one journal name")
		}
	}

	// year / yearFrom / yearTo
	var year, yearFrom, yearTo *int
	readInt := func(key string) (*int, error) {
		raw := query[key]
		if raw == "" {
			return nil, nil
		}
		n, ok := parsePositiveInt(raw)
		if !ok {
			return nil, badRequest("invalid %s", key)
		}
		return &n, nil
	}
	var err error
	if year, err = readInt("year"); err != nil {
		return f, err
	}
	if yearFrom, err = readInt("yearFrom"); err != nil {
		return f, err
	}
	if yearTo, err = readInt("yearTo"); err != nil {
		return f, err
	}

	// Intersect an explicit year into the from/to window.
	if year != nil {
		if yearFrom == nil {
			yearFrom = year
		} else if *year > *yearFrom {
			v := *year
			yearFrom = &v
		}
		if yearTo == nil {
			yearTo = year
		} else if *year < *yearTo {
			v := *year
			yearTo = &v
		}
	}

	if yearFrom != nil && yearTo != nil && *yearFrom > *yearTo {
		return f, badRequest("yearFrom cannot be greater than yearTo")
	}

	f.YearFrom = yearFrom
	f.YearTo = yearTo

	if t := strings.TrimSpace(query["type"]); t != "" {
		f.Type = t
	}

	f.Q = strings.TrimSpace(query["q"])

	// The JS implementation is `Math.max(1, parsePositiveInt(v, def) || def)`.
	// `|| def` means a literal 0 falls back to the default, not to 1. Replicate
	// that exactly, otherwise pageSize=0 differs (20 vs 1).
	if raw := query["page"]; raw != "" {
		if n, ok := parsePositiveInt(raw); ok {
			if n == 0 {
				n = 1
			}
			if n < 1 {
				n = 1
			}
			f.Page = n
		}
	}
	if raw := query["pageSize"]; raw != "" {
		if n, ok := parsePositiveInt(raw); ok {
			if n == 0 {
				n = 20
			}
			if n < 1 {
				n = 1
			}
			if n > 100 {
				n = 100
			}
			f.PageSize = n
		}
	}

	return f, nil
}
