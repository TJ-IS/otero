package store

import (
	"context"
	"encoding/json"
	"strconv"
	"strings"
)

// FacetValue is one {value,count} pair.
type FacetValue struct {
	Value string `json:"value"`
	Count int    `json:"count"`
}

// Availability mirrors the availability object on /facets.
type Availability struct {
	WithDoi      int `json:"withDoi"`
	WithPdf      int `json:"withPdf"`
	WithMarkdown int `json:"withMarkdown"`
}

// YearValue is a year facet. The Node implementation emits the year as a JSON
// number, not a string, so it needs its own type.
type YearValue struct {
	Value int `json:"value"`
	Count int `json:"count"`
}

// Facets is the /facets payload.
type Facets struct {
	Journals     []FacetValue `json:"journals"`
	MissingYear  int          `json:"missingYear"`
	InvalidYear  int          `json:"invalidYear"`
	Years        []YearValue  `json:"years"`
	Types        []FacetValue `json:"types"`
	Availability Availability `json:"availability"`
}

// Overview is the /stats/overview payload.
type Overview struct {
	TotalItems     int             `json:"totalItems"`
	TotalAuthors   int             `json:"totalAuthors"`
	WithDoi        int             `json:"withDoi"`
	WithPdf        int             `json:"withPdf"`
	WithMarkdown   int             `json:"withMarkdown"`
	ResourceCounts ResourceCounts  `json:"resourceCounts"`
	Fulltext       map[string]int  `json:"fulltext"`
	ItemTypes      []ItemTypeCount `json:"itemTypes"`
	JournalCount   int             `json:"journalCount"`
}

// GetOpenFacets ports getOpenFacets().
func (s *Store) GetOpenFacets(ctx context.Context, f Filters) (*Facets, error) {
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}

	p := &queryParams{}
	filters := s.buildOpenWhere(ctx, f, ids, p, true)
	pdf := pdfPredicate
	if f.Q != "" && !s.legacySearch {
		// Probe the attachment index only for matching papers.
		pdf = `EXISTS (SELECT 1 ` + pdfAttachmentsSQL + ` AND a."parentItemID"=i."itemID")`
	}
	query := strings.NewReplacer("/*filters*/", filters, "/*year*/", publicationYearSQL, "/*pdf*/", pdf).Replace(facetsSQL)

	var fieldRowsRaw, typeRowsRaw, availRaw []byte
	err = s.pool.QueryRow(ctx, query, p.values...).Scan(&fieldRowsRaw, &typeRowsRaw, &availRaw)
	if err != nil {
		return nil, err
	}

	type fieldRow struct {
		Field string `json:"field"`
		Value string `json:"value"`
		Count int    `json:"count"`
	}
	var frows []fieldRow
	if err := json.Unmarshal(fieldRowsRaw, &frows); err != nil {
		return nil, err
	}

	var types []FacetValue
	if err := json.Unmarshal(typeRowsRaw, &types); err != nil {
		return nil, err
	}
	if types == nil {
		types = []FacetValue{}
	}

	var avail Availability
	if err := json.Unmarshal(availRaw, &avail); err != nil {
		return nil, err
	}

	// journals: keep whitelist order
	counts := map[string]int{}
	yearCounts := map[int]int{}
	maxYear := 2099
	for _, r := range frows {
		switch r.Field {
		case "publicationTitle":
			if CurrentScope(ctx).Contains(r.Value) {
				counts[r.Value] += r.Count
			}
		case "date":
			y, _ := strconv.Atoi(r.Value)
			yearCounts[y] += r.Count
		}
	}

	journals := make([]FacetValue, 0, CurrentScope(ctx).JournalCount)
	for _, name := range CurrentScope(ctx).Names() {
		if c, ok := counts[name]; ok {
			journals = append(journals, FacetValue{Value: name, Count: c})
		}
	}

	// years ascending
	years := make([]YearValue, 0, len(yearCounts))
	for y := 1500; y <= maxYear; y++ {
		if c, ok := yearCounts[y]; ok {
			years = append(years, YearValue{Value: y, Count: c})
		}
	}

	return &Facets{MissingYear: yearCounts[0], InvalidYear: yearCounts[-1], Journals: journals, Years: years, Types: types, Availability: avail}, nil
}

func (s *Store) GetOpenOverviewStats(ctx context.Context) (*Overview, error) {
	result, err := s.GetInternalOverviewStats(ctx)
	if err != nil {
		return nil, err
	}
	return &result.Overview, nil
}

func (s *Store) GetOpenTimeline(ctx context.Context, f Filters) (*Timeline, error) {
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}
	p := &queryParams{}
	return s.timeline(ctx, s.buildOpenWhere(ctx, f, ids, p, false), p)
}
