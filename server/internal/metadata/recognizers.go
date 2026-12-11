package metadata

import (
	"context"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strings"
)

var (
	doiPattern  = regexp.MustCompile(`\b10\.\d{4,9}/[-._;()/:A-Za-z0-9]+`)
	arxivNew    = regexp.MustCompile(`\b(?:arXiv:?)?(\d{4}\.\d{4,5}(?:v\d+)?)\b`)
	arxivOld    = regexp.MustCompile(`\b([a-z-]+/\d{7}(?:v\d+)?)\b`)
	isbnPattern = regexp.MustCompile(`[0-9Xx][0-9\- Xx]*[0-9Xx]`)
)

// NormalizeDOI ports utils/doi.normalizeDoi().
func NormalizeDOI(value string) string {
	value = strings.TrimSpace(value)
	value = regexp.MustCompile(`(?i)^https?://(dx\.)?doi\.org/`).ReplaceAllString(value, "")
	value = regexp.MustCompile(`[.;,)\]]+$`).ReplaceAllString(value, "")
	return value
}

// ExtractDOI ports utils/doi.extractDoi().
func ExtractDOI(text string) string {
	match := doiPattern.FindString(text)
	if match == "" {
		return ""
	}
	return NormalizeDOI(match)
}

// ExtractArxivID ports recognizers/arxiv.extractArxivId().
func ExtractArxivID(text string) string {
	if match := arxivNew.FindStringSubmatch(text); match != nil {
		return match[1]
	}
	if match := arxivOld.FindStringSubmatch(text); match != nil {
		return match[1]
	}
	return ""
}

func cleanISBN(value string) string {
	value = strings.ToUpper(value)
	var out strings.Builder
	for _, char := range value {
		if (char >= '0' && char <= '9') || char == 'X' {
			out.WriteRune(char)
		}
	}
	cleaned := out.String()
	if len(cleaned) == 10 || len(cleaned) == 13 {
		return cleaned
	}
	return ""
}

func validISBN(value string) bool {
	cleaned := cleanISBN(value)
	if cleaned == "" {
		return false
	}
	if len(cleaned) == 10 {
		sum := 0
		for i := 0; i < 9; i++ {
			digit := int(cleaned[i] - '0')
			if digit < 0 || digit > 9 {
				return false
			}
			sum += digit * (10 - i)
		}
		last := 10
		if cleaned[9] != 'X' {
			last = int(cleaned[9] - '0')
		}
		sum += last
		return sum%11 == 0
	}
	sum := 0
	for i := 0; i < 13; i++ {
		digit := int(cleaned[i] - '0')
		if digit < 0 || digit > 9 {
			return false
		}
		if i%2 == 0 {
			sum += digit
		} else {
			sum += digit * 3
		}
	}
	return sum%10 == 0
}

func isbn13(value string) string {
	cleaned := cleanISBN(value)
	if cleaned == "" {
		return ""
	}
	if len(cleaned) == 13 {
		return cleaned
	}
	if len(cleaned) != 10 {
		return ""
	}
	core := "978" + cleaned[:9]
	sum := 0
	for i := 0; i < 12; i++ {
		if i%2 == 0 {
			sum += int(core[i] - '0')
		} else {
			sum += int(core[i]-'0') * 3
		}
	}
	check := (10 - sum%10) % 10
	return fmt.Sprintf("%s%d", core, check)
}

// ExtractISBN ports utils/isbn.extractIsbn().
func ExtractISBN(text string) string {
	for _, raw := range isbnPattern.FindAllString(text, -1) {
		if value := cleanISBN(raw); value != "" && validISBN(value) {
			return isbn13(value)
		}
	}
	return ""
}

// ArxivEntry is the parsed Atom entry shape from recognizers/arxiv.js.
type ArxivEntry struct {
	ID              string
	Title           string
	Summary         string
	Published       string
	Authors         []string
	PDFURL          string
	DOI             string
	JournalRef      string
	PrimaryCategory string
}

type atomFeed struct {
	Entries []atomEntry `xml:"entry"`
}

type atomEntry struct {
	ID         string         `xml:"id"`
	Title      string         `xml:"title"`
	Summary    string         `xml:"summary"`
	Published  string         `xml:"published"`
	Authors    []atomAuthor   `xml:"author"`
	Links      []atomLink     `xml:"link"`
	JournalRef string         `xml:"journal_ref"`
	Categories []atomCategory `xml:"category"`
}

type atomAuthor struct {
	Name string `xml:"name"`
}

type atomLink struct {
	Href  string `xml:"href,attr"`
	Title string `xml:"title,attr"`
}

type atomCategory struct {
	Term string `xml:"term,attr"`
}

// FetchArxiv ports recognizers/arxiv.fetchById().
func FetchArxiv(ctx context.Context, id string) (*ArxivEntry, error) {
	if id == "" {
		return nil, fmt.Errorf("arxiv id required")
	}
	ctx, cancel := context.WithTimeout(ctx, RecognizerTimeout)
	defer cancel()
	endpoint := ArxivURL + "?id_list=" + url.QueryEscape(id)
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("User-Agent", UserAgent)
	resp, err := http.DefaultClient.Do(request)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("arxiv status %d", resp.StatusCode)
	}
	var feed atomFeed
	if err := xml.NewDecoder(resp.Body).Decode(&feed); err != nil {
		return nil, err
	}
	if len(feed.Entries) == 0 {
		return nil, fmt.Errorf("arxiv entry not found")
	}
	entry := feed.Entries[0]
	out := &ArxivEntry{
		ID: strings.TrimSpace(entry.ID), Title: collapseSpace(entry.Title),
		Summary: collapseSpace(entry.Summary), Published: strings.TrimSpace(entry.Published),
		JournalRef: strings.TrimSpace(entry.JournalRef),
	}
	for _, author := range entry.Authors {
		if name := strings.TrimSpace(author.Name); name != "" {
			out.Authors = append(out.Authors, name)
		}
	}
	for _, link := range entry.Links {
		switch link.Title {
		case "pdf":
			out.PDFURL = link.Href
		case "doi":
			out.DOI = link.Href
		}
	}
	if len(entry.Categories) > 0 {
		out.PrimaryCategory = entry.Categories[0].Term
	}
	return out, nil
}

// OpenLibraryEntry is the subset of the books API consumed by the mapper.
type OpenLibraryEntry struct {
	Title         string `json:"title"`
	Subtitle      string `json:"subtitle"`
	PublishDate   string `json:"publish_date"`
	NumberOfPages int    `json:"number_of_pages"`
	URL           string `json:"url"`
	Notes         string `json:"notes"`
	Publishers    []struct {
		Name     string `json:"name"`
		Location string `json:"location"`
	} `json:"publishers"`
	Authors []struct {
		Name string `json:"name"`
	} `json:"authors"`
	Identifiers struct {
		ISBN13 []string `json:"isbn_13"`
		ISBN10 []string `json:"isbn_10"`
	} `json:"identifiers"`
}

// FetchOpenLibrary ports recognizers/openlibrary.fetchByIsbn().
func FetchOpenLibrary(ctx context.Context, isbn string) (*OpenLibraryEntry, error) {
	if isbn == "" {
		return nil, fmt.Errorf("isbn required")
	}
	ctx, cancel := context.WithTimeout(ctx, RecognizerTimeout)
	defer cancel()
	bibkey := "ISBN:" + isbn
	endpoint := OpenLibraryURL + "?bibkeys=" + url.QueryEscape(bibkey) + "&format=json&jscmd=data"
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("User-Agent", UserAgent)
	resp, err := http.DefaultClient.Do(request)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("openlibrary status %d", resp.StatusCode)
	}
	var payload map[string]OpenLibraryEntry
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil, err
	}
	entry, ok := payload[bibkey]
	if !ok {
		return nil, fmt.Errorf("openlibrary entry not found")
	}
	return &entry, nil
}

// PDFInfo is the embedded Info dictionary plus first-page text.
type PDFInfo struct {
	Title        string
	Author       string
	Subject      string
	Keywords     string
	Creator      string
	Producer     string
	CreationDate string
	ModDate      string
	DOI          string
	ISBN         string
}

// PDFExtraction is the pdfParser.extractPdf() result shape.
type PDFExtraction struct {
	Info          PDFInfo
	FirstPageText string
	Pages         []string
	NumPages      int
}

// Fallback is the fromPdfExtraction() result.
type Fallback struct {
	Title        string
	Authors      []Creator
	DOI          string
	AbstractNote string
	ISBN         string
	Date         string
}

// FallbackFromPDF ports recognizers/fallback.fromPdfExtraction().
func FallbackFromPDF(extraction PDFExtraction) Fallback {
	out := Fallback{
		Title: extraction.Info.Title, DOI: extraction.Info.DOI,
		AbstractNote: extraction.Info.Subject,
	}
	out.Authors = parseInfoAuthors(extraction.Info.Author)
	text := extraction.FirstPageText
	if out.DOI == "" {
		out.DOI = ExtractDOI(text)
	}
	out.ISBN = ExtractISBN(text)
	if out.Date == "" {
		out.Date = PickYear(text)
	}
	if out.Title == "" {
		firstLine := strings.TrimSpace(strings.Split(text, "\n")[0])
		if firstLine != "" && len([]rune(firstLine)) <= 300 {
			out.Title = firstLine
		}
	}
	return out
}

func parseInfoAuthors(author string) []Creator {
	author = strings.TrimSpace(author)
	if author == "" {
		return []Creator{}
	}
	splitter := regexp.MustCompile(`\s+and\s+|[,;]\s*`)
	parts := splitter.Split(author, -1)
	out := []Creator{}
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		tokens := strings.Fields(part)
		if len(tokens) == 1 {
			out = append(out, Creator{Name: tokens[0], LastName: tokens[0], FieldMode: 1})
			continue
		}
		out = append(out, Creator{
			FirstName: strings.Join(tokens[:len(tokens)-1], " "),
			LastName:  tokens[len(tokens)-1], CreatorType: "author",
		})
	}
	return out
}

func collapseSpace(value string) string {
	return strings.Join(strings.Fields(value), " ")
}

// MapArxiv ports metadataMapper.mapArxiv().
func MapArxiv(entry *ArxivEntry) Mapped {
	fields := map[string]string{}
	if entry == nil {
		return Mapped{ItemType: "preprint", Fields: fields, Creators: []Creator{}}
	}
	if entry.Title != "" {
		fields["title"] = decodeEntities(entry.Title)
	}
	if entry.Summary != "" {
		fields["abstractNote"] = decodeEntities(entry.Summary)
	}
	if year := PickYear(entry.Published); year != "" {
		fields["date"] = year
	}
	if entry.DOI != "" {
		fields["DOI"] = entry.DOI
	}
	if entry.ID != "" {
		fields["url"] = entry.ID
	}
	if entry.PDFURL != "" {
		fields["url"] = entry.PDFURL
	}
	if entry.PrimaryCategory != "" {
		fields["repository"] = "arXiv (" + entry.PrimaryCategory + ")"
	}
	fields["extra"] = "arXiv: " + entry.ID
	creators := []Creator{}
	for _, name := range entry.Authors {
		creator := SplitNames(name)
		if creator.CreatorType == "" {
			creator.CreatorType = "author"
		}
		creators = append(creators, creator)
	}
	return Mapped{ItemType: "preprint", Fields: fields, Creators: creators}
}

// MapOpenLibrary ports metadataMapper.mapOpenlibrary().
func MapOpenLibrary(entry *OpenLibraryEntry) Mapped {
	fields := map[string]string{}
	if entry == nil {
		return Mapped{ItemType: "book", Fields: fields, Creators: []Creator{}}
	}
	if entry.Title != "" {
		fields["title"] = decodeEntities(entry.Title)
	}
	if entry.Subtitle != "" {
		fields["title"] = decodeEntities(entry.Title) + ": " + decodeEntities(entry.Subtitle)
	}
	if len(entry.Publishers) > 0 {
		if entry.Publishers[0].Name != "" {
			fields["publisher"] = entry.Publishers[0].Name
		}
		if entry.Publishers[0].Location != "" {
			fields["place"] = entry.Publishers[0].Location
		}
	}
	if year := PickYear(entry.PublishDate); year != "" {
		fields["date"] = year
	}
	if entry.NumberOfPages > 0 {
		fields["numPages"] = fmt.Sprintf("%d", entry.NumberOfPages)
	}
	if entry.URL != "" {
		fields["url"] = entry.URL
	}
	if entry.Notes != "" {
		fields["abstractNote"] = entry.Notes
	}
	if len(entry.Identifiers.ISBN13) > 0 {
		fields["ISBN"] = entry.Identifiers.ISBN13[0]
	} else if len(entry.Identifiers.ISBN10) > 0 {
		fields["ISBN"] = entry.Identifiers.ISBN10[0]
	}
	creators := []Creator{}
	for _, author := range entry.Authors {
		creator := SplitNames(author.Name)
		if creator.CreatorType == "" {
			creator.CreatorType = "author"
		}
		creators = append(creators, creator)
	}
	return Mapped{ItemType: "book", Fields: fields, Creators: creators}
}

// MapFallback ports metadataMapper.mapFallback().
func MapFallback(fallback Fallback) Mapped {
	fields := map[string]string{}
	if fallback.Title != "" {
		fields["title"] = fallback.Title
	}
	if fallback.Date != "" {
		fields["date"] = fallback.Date
	}
	if fallback.DOI != "" {
		fields["DOI"] = fallback.DOI
	}
	if fallback.AbstractNote != "" {
		fields["abstractNote"] = fallback.AbstractNote
	}
	creators := make([]Creator, 0, len(fallback.Authors))
	for _, author := range fallback.Authors {
		author.CreatorType = "author"
		creators = append(creators, author)
	}
	return Mapped{ItemType: "document", Fields: fields, Creators: creators}
}

// Recognize runs recognizers in Zotero's priority order and returns the source
// name plus the mapped item payload.
func Recognize(ctx context.Context, extraction PDFExtraction) (string, Mapped) {
	text := strings.Join([]string{
		extraction.Info.Title, extraction.Info.Subject, extraction.FirstPageText,
	}, "\n")

	arxivID := ExtractArxivID(text)
	if arxivID != "" {
		if entry, err := FetchArxiv(ctx, arxivID); err == nil {
			return "arxiv", MapArxiv(entry)
		}
	}
	doi := NormalizeDOI(extraction.Info.DOI)
	if doi == "" {
		doi = ExtractDOI(text)
	}
	if doi != "" {
		if message, err := FetchCrossref(ctx, doi); err == nil {
			return "crossref", MapCrossref(message)
		}
	}
	isbn := cleanISBN(extraction.Info.ISBN)
	if isbn == "" {
		isbn = ExtractISBN(text)
	}
	if isbn != "" {
		if entry, err := FetchOpenLibrary(ctx, isbn); err == nil {
			return "openlibrary", MapOpenLibrary(entry)
		}
	}
	return "fallback", MapFallback(FallbackFromPDF(extraction))
}
