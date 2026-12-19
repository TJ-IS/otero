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
	Status      int      `json:"-"`
	Message     string   `json:"error"`
	Code        string   `json:"code,omitempty"`
	Param       string   `json:"param,omitempty"`
	Hint        string   `json:"hint,omitempty"`
	Suggestions []string `json:"suggestions,omitempty"`
}

func (e *FilterError) Error() string { return e.Message }

func badRequest(format string, args ...any) *FilterError {
	return &FilterError{Status: 400, Message: fmt.Sprintf(format, args...)}
}

func InvalidParameter(param, message, hint string) *FilterError {
	return &FilterError{Status: 400, Message: message, Code: "INVALID_PARAMETER", Param: param, Hint: hint}
}

func (scope *Scope) UnknownJournal(param, name string) *FilterError {
	err := InvalidParameter(param, "unknown journal: "+name, "Use an exact journal name from /journals?scope="+scope.Code)
	err.Code = "UNKNOWN_JOURNAL"
	for _, j := range scope.Journals {
		if strings.EqualFold(name, j.Name) || strings.EqualFold(name, j.Abbr) {
			err.Suggestions = append(err.Suggestions, j.Name)
		}
	}
	return err
}

// Filters mirrors the JS parseOpenFilters() return value.
type Filters struct {
	SearchIn, Match                 string
	Compact                         bool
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
	f := Filters{
		Page: 1, PageSize: 20, HasPDF: query["hasPdf"], HasFullText: query["hasFullText"], YearStatus: query["yearStatus"],
		Q: strings.TrimSpace(query["q"]), SearchIn: query["searchIn"], Match: query["match"], Compact: query["view"] == "compact",
	}

	journalRaw := strings.TrimSpace(query["journal"])
	journalsRaw := strings.TrimSpace(query["journals"])

	if journalRaw != "" && journalsRaw != "" {
		return f, InvalidParameter("journal", "use either journal or journals, not both", "Use journal for one name or journals for a list")
	}

	if journalRaw != "" {
		if journalRaw == UnfiledName {
			return f, InvalidParameter("journal", `journal "待归档" is not available on the open API`, "Use one exact name from /journals")
		}
		if !scope.Contains(journalRaw) {
			return f, scope.UnknownJournal("journal", journalRaw)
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
				return f, scope.UnknownJournal("journals", strings.TrimSpace(name))
			}
			f.Journals = append(f.Journals, match)
			rest = strings.Trim(rest[len(match):], ", \t\r\n")
		}
		if len(f.Journals) == 0 {
			return f, InvalidParameter("journals", "journals must list at least one journal name", "Use exact names from /journals")
		}
	}

	// year / yearFrom / yearTo
	var year, yearFrom, yearTo *int
	readYear := func(key string) (*int, error) {
		raw := query[key]
		if raw == "" {
			return nil, nil
		}
		value := strings.TrimSpace(raw)
		year, err := strconv.ParseUint(value, 10, 16)
		if err != nil || len(value) != 4 {
			return nil, InvalidParameter(key, "invalid "+key, "Use a four-digit year or yearFrom and yearTo for a range")
		}
		n := int(year)
		return &n, nil
	}
	var err error
	if year, err = readYear("year"); err != nil {
		return f, err
	}
	if yearFrom, err = readYear("yearFrom"); err != nil {
		return f, err
	}
	if yearTo, err = readYear("yearTo"); err != nil {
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
		return f, InvalidParameter("yearFrom", "yearFrom cannot be greater than yearTo", "Use an inclusive range containing the requested year")
	}

	f.YearFrom = yearFrom
	f.YearTo = yearTo

	if t := strings.TrimSpace(query["type"]); t != "" {
		f.Type = t
	}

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
