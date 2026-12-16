package store

import (
	"context"
	_ "embed"
	"strconv"
	"strings"
)

// Shared with the Node reference server. Only SQL fragments built by the
// repository are inserted here. User values stay in positional parameters.
//
//go:embed sql/overview.sql
var overviewSQL string

//go:embed sql/pdf_attachments.sql
var pdfAttachmentsSQL string

var pdfPredicate = `i."itemID" IN (SELECT a."parentItemID" ` + pdfAttachmentsSQL + `)`

//go:embed sql/journal_years.sql
var journalYearsSQL string

//go:embed sql/journal_missing_pdf_dois.sql
var journalMissingPDFDOIsSQL string

//go:embed sql/year.sql
var publicationYearSQL string

//go:embed sql/facets.sql
var facetsSQL string

//go:embed sql/timeline.sql
var timelineSQL string

const fullTextPredicate = `EXISTS (SELECT FROM "itemFullText" ft WHERE ft."itemID"=i."itemID" AND ft.state='done')`

type ResourceCounts struct {
	Both         int `json:"both"`
	PDFOnly      int `json:"pdfOnly"`
	FullTextOnly int `json:"fullTextOnly"`
	Neither      int `json:"neither"`
}

type Timeline struct {
	Years       []YearCount `json:"years"`
	MissingYear int         `json:"missingYear"`
	InvalidYear int         `json:"invalidYear"`
}

func (s *Store) overview(ctx context.Context, where string, p *queryParams) (*InternalOverview, error) {
	var o InternalOverview
	o.JournalCount = CurrentScope(ctx).JournalCount
	sql := strings.NewReplacer("/*journals*/", where, "/*editor*/", strconv.FormatBool(CurrentScope(ctx).Editor), "/*pdf*/", pdfPredicate).Replace(overviewSQL)
	err := s.pool.QueryRow(ctx, sql, p.values...).Scan(&o.TotalItems, &o.TotalAuthors, &o.WithDoi, &o.WithPdf, &o.WithMarkdown, &o.ResourceCounts, &o.TotalCreators, &o.WithAttachment, &o.Fulltext, &o.ItemTypes)
	return &o, err
}

func (s *Store) timeline(ctx context.Context, where string, p *queryParams) (*Timeline, error) {
	sql := strings.NewReplacer("/*visible*/", where, "/*year*/", publicationYearSQL).Replace(timelineSQL)
	rows, err := s.pool.Query(ctx, sql, p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := &Timeline{Years: []YearCount{}}
	for rows.Next() {
		var point YearCount
		if err := rows.Scan(&point.Year, &point.Count); err != nil {
			return nil, err
		}
		switch point.Year {
		case 0:
			result.MissingYear = point.Count
		case -1:
			result.InvalidYear = point.Count
		default:
			result.Years = append(result.Years, point)
		}
	}
	return result, rows.Err()
}

// List, total and batch selection must use identical resource predicates.
func resourceFilters(f Filters) string {
	conditions := []string{}
	for _, filter := range []struct {
		value     string
		predicate string
	}{{f.HasPDF, pdfPredicate}, {f.HasFullText, fullTextPredicate}} {
		switch filter.value {
		case "true", "1":
			conditions = append(conditions, filter.predicate)
		case "false", "0":
			conditions = append(conditions, "NOT "+filter.predicate)
		case "":
		default:
			return "FALSE"
		}
	}
	if f.YearStatus != "" {
		check := `EXISTS (SELECT FROM "itemData" d JOIN "itemDataValues" v USING("valueID")
    WHERE d."itemID"=i."itemID" AND d."fieldID"=(SELECT "fieldID" FROM fields WHERE "fieldName"='date') AND `
		switch f.YearStatus {
		case "missing":
			conditions = append(conditions, `NOT `+check+`btrim(v.value)<>'')`)
		case "invalid":
			conditions = append(conditions, check+publicationYearSQL+`=-1)`)
		default:
			return "FALSE"
		}
	}
	if len(conditions) == 0 {
		return "TRUE"
	}
	return strings.Join(conditions, " AND ")
}
