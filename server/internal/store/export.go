package store

import (
	"context"
	"regexp"
	"strings"
)

var (
	yearExportRe = regexp.MustCompile(`\b(19|20)[0-9]{2}\b`)
	// escapeLatexTargets mirrors the character class in exportService.js.
	latexEscapeRe  = regexp.MustCompile("[{}_^~#&$%]")
	latexSlashRe   = regexp.MustCompile(`\\`)
	latexStripRe   = regexp.MustCompile(`[<>"]`)
	bibtexKeyStrip = regexp.MustCompile(`[^a-z0-9]`)
)

// escapeLatex ports escapeLatex() exactly, including replacement order.
func escapeLatex(s string) string {
	if s == "" {
		return ""
	}
	s = latexSlashRe.ReplaceAllString(s, `\\`)
	s = latexEscapeRe.ReplaceAllStringFunc(s, func(m string) string { return `\` + m })
	s = latexStripRe.ReplaceAllString(s, "")
	return s
}

// toBibtexID ports toBibtexId().
func toBibtexID(item ItemJSON) string {
	k := bibtexKeyStrip.ReplaceAllString(strings.ToLower(item.Key), "")
	if k == "" {
		return "unknown"
	}
	return k
}

// formatAuthorsBibtex ports formatAuthorsBibtex().
func formatAuthorsBibtex(cs []Creator) string {
	out := make([]string, 0, len(cs))
	for _, c := range cs {
		if c.FieldMode == 1 || c.FirstName == "" {
			if c.LastName != "" {
				out = append(out, c.LastName)
			}
			continue
		}
		out = append(out, c.LastName+", "+c.FirstName)
	}
	return strings.Join(out, " and ")
}

// formatAuthorsRis ports formatAuthorsRis().
func formatAuthorsRis(cs []Creator) string {
	out := make([]string, 0, len(cs))
	for _, c := range cs {
		last := c.LastName
		if last == "" {
			continue
		}
		line := "AU  - " + last
		if c.FirstName != "" {
			line += ", " + c.FirstName
		}
		out = append(out, line)
	}
	return strings.Join(out, "\n")
}

var bibtexTypeMap = map[string]string{
	"journalArticle":  "article",
	"preprint":        "article",
	"book":            "book",
	"bookSection":     "incollection",
	"conferencePaper": "inproceedings",
	"thesis":          "phdthesis",
	"report":          "techreport",
	"document":        "misc",
}

var risTypeMap = map[string]string{
	"journalArticle":  "JOUR",
	"preprint":        "JOUR",
	"book":            "BOOK",
	"bookSection":     "CHAP",
	"conferencePaper": "CPAPER",
	"thesis":          "THES",
	"report":          "RPRT",
	"document":        "GEN",
}

// ToBibtex ports toBibtex().
func ToBibtex(item ItemJSON) string {
	f := item.Fields
	get := func(k string) string {
		if f == nil {
			return ""
		}
		v, _ := f.Get(k)
		return v
	}

	bt, ok := bibtexTypeMap[item.ItemType]
	if !ok {
		bt = "misc"
	}

	lines := []string{"@" + bt + "{" + toBibtexID(item) + ","}
	if v := get("title"); v != "" {
		lines = append(lines, "  title = {"+escapeLatex(v)+"},")
	}
	if authors := formatAuthorsBibtex(item.Creators); authors != "" {
		lines = append(lines, "  author = {"+escapeLatex(authors)+"},")
	}
	if v := get("publicationTitle"); v != "" {
		lines = append(lines, "  journal = {"+escapeLatex(v)+"},")
	}
	if v := get("date"); v != "" {
		year := v
		if m := yearExportRe.FindString(v); m != "" {
			year = m
		}
		lines = append(lines, "  year = {"+year+"},")
	}
	if v := get("volume"); v != "" {
		lines = append(lines, "  volume = {"+v+"},")
	}
	if v := get("issue"); v != "" {
		lines = append(lines, "  number = {"+v+"},")
	}
	if v := get("pages"); v != "" {
		lines = append(lines, "  pages = {"+v+"},")
	}
	if v := get("DOI"); v != "" {
		lines = append(lines, "  doi = {"+v+"},")
	}
	if v := get("ISBN"); v != "" {
		lines = append(lines, "  isbn = {"+v+"},")
	}
	if v := get("publisher"); v != "" {
		lines = append(lines, "  publisher = {"+escapeLatex(v)+"},")
	}
	if v := get("url"); v != "" {
		lines = append(lines, "  url = {"+v+"},")
	}
	if v := get("abstractNote"); v != "" {
		lines = append(lines, "  abstract = {"+escapeLatex(v)+"},")
	}
	lines = append(lines, "}")
	return strings.Join(lines, "\n")
}

// ToRis ports toRis().
func ToRis(item ItemJSON) string {
	f := item.Fields
	get := func(k string) string {
		if f == nil {
			return ""
		}
		v, _ := f.Get(k)
		return v
	}

	rt, ok := risTypeMap[item.ItemType]
	if !ok {
		rt = "GEN"
	}
	lines := []string{"TY  - " + rt}
	if v := get("title"); v != "" {
		lines = append(lines, "TI  - "+v)
	}
	if authors := formatAuthorsRis(item.Creators); authors != "" {
		lines = append(lines, authors)
	}
	if v := get("publicationTitle"); v != "" {
		lines = append(lines, "JO  - "+v)
	}
	if v := get("date"); v != "" {
		if m := yearExportRe.FindString(v); m != "" {
			lines = append(lines, "PY  - "+m)
		}
	}
	if v := get("volume"); v != "" {
		lines = append(lines, "VL  - "+v)
	}
	if v := get("issue"); v != "" {
		lines = append(lines, "IS  - "+v)
	}
	if v := get("pages"); v != "" {
		lines = append(lines, "SP  - "+v)
	}
	if v := get("DOI"); v != "" {
		lines = append(lines, "DO  - "+v)
	}
	if v := get("ISBN"); v != "" {
		lines = append(lines, "SN  - "+v)
	}
	if v := get("publisher"); v != "" {
		lines = append(lines, "PB  - "+v)
	}
	if v := get("abstractNote"); v != "" {
		lines = append(lines, "AB  - "+v)
	}
	if v := get("url"); v != "" {
		lines = append(lines, "UR  - "+v)
	}
	lines = append(lines, "ER  - ")
	return strings.Join(lines, "\n")
}

// ToBibtexBatch joins items with a blank line, matching toBibtexBatch().
func ToBibtexBatch(items []ItemJSON) string {
	parts := make([]string, len(items))
	for i, it := range items {
		parts[i] = ToBibtex(it)
	}
	return strings.Join(parts, "\n\n")
}

// ToRisBatch joins items with a blank line, matching toRisBatch().
func ToRisBatch(items []ItemJSON) string {
	parts := make([]string, len(items))
	for i, it := range items {
		parts[i] = ToRis(it)
	}
	return strings.Join(parts, "\n\n")
}

// ExportItems formats batches as the result is read. A staged keyword export
// uses one query so all its pages see exactly the same candidate set.
func (s *Store) ExportItems(ctx context.Context, opts ListItemsOptions, format string) (string, int, error) {
	encode := ToBibtexBatch
	if format == "ris" {
		encode = ToRisBatch
	}
	var content strings.Builder
	count := 0
	appendBatch := func(items []ItemJSON) {
		if count > 0 {
			content.WriteString("\n\n")
		}
		content.WriteString(encode(items))
		count += len(items)
	}
	opts.Filters.PageSize = 200
	opts.TopLevelOnly = true
	if strings.TrimSpace(opts.Search) != "" && (!s.legacySearch || opts.Filters.SearchIn != "") {
		opts.Filters.Page = 1
		opts.exportBatch = appendBatch
		_, err := s.listItemsCore(ctx, opts)
		if err != nil {
			return "", 0, err
		}
		return content.String(), count, nil
	}
	for opts.Filters.Page = 1; ; opts.Filters.Page++ {
		result, err := s.listItemsCore(ctx, opts)
		if err != nil {
			return "", 0, err
		}
		if len(result.Items) > 0 {
			appendBatch(result.Items)
		}
		if opts.Filters.Page >= result.TotalPages {
			break
		}
	}
	return content.String(), count, nil
}
