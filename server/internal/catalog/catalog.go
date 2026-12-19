// Package catalog manages the journal authority and versioned lists shipped with Otero.
package catalog

import (
	"embed"
	"encoding/json"
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"
)

//go:embed journals.json lists/*/*.json schema.sql
var files embed.FS

type Catalog struct {
	Journals []Journal `json:"journals"`
	Lineage  []struct {
		From, To, Relation string
		Year               *int
	} `json:"lineage"`
	Versions []Edition `json:"versions"`
}
type Journal struct {
	Title     string   `json:"title"`
	Abbr      *string  `json:"abbr"`
	Publisher *string  `json:"publisher"`
	Homepage  *string  `json:"homepage"`
	Status    string   `json:"status"`
	Serial    *bool    `json:"serial"`
	Aliases   []string `json:"aliases"`
	ISSNs     []struct {
		ISSN string `json:"issn"`
		Kind string `json:"kind"`
	} `json:"issns"`
}
type Edition struct {
	Code    string   `json:"code"`
	Name    string   `json:"name"`
	Version string   `json:"version"`
	From    string   `json:"from"`
	To      *string  `json:"to"`
	Source  string   `json:"source"`
	Members []string `json:"members"`
}

func Load() (*Catalog, error) {
	var c Catalog
	data, err := files.ReadFile("journals.json")
	if err != nil {
		return nil, err
	}
	if err = json.Unmarshal(data, &c); err != nil {
		return nil, err
	}
	dirs, err := files.ReadDir("lists")
	if err != nil {
		return nil, err
	}
	for _, dir := range dirs {
		path := "lists/" + dir.Name()
		versions, err := files.ReadDir(path)
		if err != nil {
			return nil, err
		}
		for _, entry := range versions {
			data, err := files.ReadFile(path + "/" + entry.Name())
			if err != nil {
				return nil, err
			}
			var v Edition
			if err = json.Unmarshal(data, &v); err != nil {
				return nil, err
			}
			c.Versions = append(c.Versions, v)
		}
	}
	slices.SortStableFunc(c.Versions, func(a, b Edition) int { return strings.Compare(a.From, b.From) })
	return &c, c.validate()
}
func (c *Catalog) Counts() map[string]int {
	counts := map[string]int{}
	union := map[string]bool{}
	for _, v := range c.Versions {
		if v.To != nil {
			continue
		}
		counts[v.Code] = len(v.Members)
		for _, name := range v.Members {
			union[name] = true
		}
	}
	counts["all"] = len(union)
	return counts
}

var punctuation = regexp.MustCompile(`[\p{P}\s\p{Z}]+`)
var issnPattern = regexp.MustCompile(`^\d{4}-\d{3}[\dX]$`)
var codePattern = regexp.MustCompile(`^[A-Z][A-Z0-9_-]*$`)

func validISSN(number string) bool {
	if !issnPattern.MatchString(number) {
		return false
	}
	sum := 0
	for i, d := range strings.ReplaceAll(number, "-", "") {
		value := int(d - '0')
		if d == 'X' {
			value = 10
		}
		sum += (8 - i) * value
	}
	return sum%11 == 0
}
func validURL(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == "https" && u.Host != ""
}
func (c *Catalog) validate() error {
	titles := map[string]bool{}
	names := map[string]string{}
	numbers := map[string]bool{}
	for _, j := range c.Journals {
		if j.Title == "" || strings.TrimSpace(j.Title) != j.Title || titles[j.Title] || j.Serial == nil || (j.Status != "active" && j.Status != "ceased") || j.Homepage != nil && !validURL(*j.Homepage) {
			return fmt.Errorf("invalid or duplicate journal %q", j.Title)
		}
		titles[j.Title] = true
		aliases := map[string]bool{}
		for _, name := range append([]string{j.Title}, j.Aliases...) {
			key := strings.TrimSpace(punctuation.ReplaceAllString(strings.ReplaceAll(strings.ToLower(name), "&", " and "), " "))
			if key == "" || names[key] != "" && names[key] != j.Title || aliases[name] {
				return fmt.Errorf("ambiguous journal name %q", name)
			}
			aliases[name] = true
			names[key] = j.Title
		}
		for _, id := range j.ISSNs {
			if numbers[id.ISSN] || !validISSN(id.ISSN) || !slices.Contains([]string{"print", "electronic", "link", "unknown"}, id.Kind) {
				return fmt.Errorf("invalid or duplicate ISSN %q", id.ISSN)
			}
			numbers[id.ISSN] = true
		}
	}
	for _, l := range c.Lineage {
		if !titles[l.From] || !titles[l.To] || l.From == l.To {
			return fmt.Errorf("invalid journal lineage %s to %s", l.From, l.To)
		}
	}
	labels := map[string]bool{}
	last := map[string]*string{}
	for _, v := range c.Versions {
		id := v.Code + "/" + v.Version
		if !codePattern.MatchString(v.Code) || v.Code == "ALL" || v.Code == "MAINTENANCE" || strings.TrimSpace(v.Version) == "" || v.Version == "current" || labels[id] || !validURL(v.Source) || strings.TrimSpace(v.Name) == "" || len(v.Members) == 0 {
			return fmt.Errorf("invalid edition %q", id)
		}
		labels[id] = true
		if _, err := time.Parse(time.DateOnly, v.From); err != nil {
			return err
		}
		if v.To != nil {
			if _, err := time.Parse(time.DateOnly, *v.To); err != nil || *v.To < v.From {
				return fmt.Errorf("invalid end date for %s", id)
			}
		}
		if end, ok := last[v.Code]; ok && (end == nil || *end >= v.From) {
			return fmt.Errorf("overlapping dates for %s", id)
		}
		last[v.Code] = v.To
		seen := map[string]bool{}
		for _, m := range v.Members {
			if !titles[m] || seen[m] {
				return fmt.Errorf("unknown or duplicate member %q in %s", m, id)
			}
			seen[m] = true
		}
	}
	if _, ok := last["AIS"]; !ok {
		return fmt.Errorf("AIS list required")
	}
	for code, end := range last {
		if end != nil {
			return fmt.Errorf("missing current edition for %s", code)
		}
	}
	return nil
}
