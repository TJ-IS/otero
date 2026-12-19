package metadata

import (
	"html"
	"math"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/TJ-IS/otero-go/internal/store"
)

var (
	jais           = regexp.MustCompile(`(?i)^10\.(17705/1\.jais|17005/1jais)\.`)
	dss            = regexp.MustCompile(`(?i)10\.1016/i[,.](dss|im)[,.]`)
	doiPrefix      = regexp.MustCompile(`(?i)^(https?://(dx\.)?doi\.org/|doi:\s*)`)
	misqYear       = regexp.MustCompile(`(?i)misq/([12][0-9]{3})`)
	familyFragment = regexp.MustCompile(`(?i)^(recker|rosemann|green|indulska|mild|degross)$`)
	emptyParagraph = regexp.MustCompile(`(?i)<jats:p\s*/>`)
	brokenTitle    = regexp.MustCompile(`(?i)^JAIS Author Template$|â•|â€|Ã.|�`)
	brokenName     = regexp.MustCompile(`(?i)^(jene|wendy|joan|fion|dasy1|and|jr\.?)$`)
	abstractLabel  = regexp.MustCompile(`(?i)^(research (article|articles|note|essay)|issues and opinions|special issue\b|spotlight|application abstract|practice)`)
	abstractStatus = regexp.MustCompile(`(?i)corrected proof|accepted manuscript|doi:\s*10\.`)
	tags           = regexp.MustCompile(`<[^>]+>`)
)

func RepairDOI(value string) string {
	value = doiPrefix.ReplaceAllString(strings.TrimSpace(value), "")
	value = jais.ReplaceAllString(value, "10.17705/1jais.")
	return dss.ReplaceAllString(value, "10.1016/j.$1.")
}

func CleanText(value string) string {
	return strings.Join(strings.Fields(html.UnescapeString(tags.ReplaceAllString(value, " "))), " ")
}

func Placeholder(text string) bool {
	clean := CleanText(text)
	n := utf8.RuneCountInString(clean)
	return clean == "" || emptyParagraph.MatchString(text) || n <= 120 && abstractLabel.MatchString(clean) || n < 200 && abstractStatus.MatchString(clean)
}

func BrokenAuthors(creators []store.Creator) bool {
	for _, creator := range creators {
		first, last := strings.TrimSpace(creator.FirstName), strings.TrimSpace(creator.LastName)
		if first == "" && (last == "" || familyFragment.MatchString(last)) {
			return true
		}
		lower := strings.ToLower(first)
		if brokenName.MatchString(last) || strings.HasPrefix(lower, "and ") || strings.HasPrefix(lower, "and.") || strings.Contains(strings.ToLower(first+last), "t17855") {
			return true
		}
	}
	return len(creators) == 0
}

func RepairField(name, old, value string) bool {
	if old == value || value == "" {
		return false
	}
	switch name {
	case "date":
		year, err := strconv.Atoi(PickYear(value))
		current, _ := strconv.Atoi(strings.TrimSpace(old))
		return err == nil && year != 0 && math.Abs(float64(year-current)) >= 3
	case "DOI":
		return !strings.EqualFold(RepairDOI(old), RepairDOI(value))
	case "title":
		return brokenTitle.MatchString(strings.TrimSpace(old))
	case "abstractNote":
		return strings.TrimSpace(old) != "" && Placeholder(old) && !Placeholder(value) && utf8.RuneCountInString(CleanText(value)) >= 80
	}
	return false
}

func NeedsRepair(item *store.ItemJSON) bool {
	doi, _ := item.Fields.Get("DOI")
	title, _ := item.Fields.Get("title")
	date, _ := item.Fields.Get("date")
	abstract, _ := item.Fields.Get("abstractNote")
	if match := misqYear.FindStringSubmatch(doi); match != nil && RepairField("date", date, match[1]) {
		return true
	}
	return doi != RepairDOI(doi) || brokenTitle.MatchString(title) || BrokenAuthors(item.Creators) ||
		date == "" || date != PickYear(date) || abstract != "" && Placeholder(abstract)
}

func HeaderJournal(header string, names []string) string {
	normalize := func(s string) string {
		s = strings.TrimPrefix(strings.ToLower(strings.Join(strings.Fields(s), " ")), "the ")
		return strings.ReplaceAll(s, "&", "and")
	}
	text := normalize(header)
	best := ""
	for _, name := range names {
		if len(name) > len(best) && strings.Contains(text, normalize(name)) {
			best = name
		}
	}
	return best
}
