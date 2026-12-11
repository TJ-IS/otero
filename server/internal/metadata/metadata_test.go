package metadata

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestExtractPDFReadsSampleInfoAndFirstPage(t *testing.T) {
	sample := filepath.Join("..", "..", "..", "test", "fixtures", "sample.pdf")
	extraction, err := ExtractPDF(sample, 3)
	if err != nil {
		t.Fatal(err)
	}
	if extraction.NumPages != 1 || len(extraction.Pages) != 1 {
		t.Fatalf("pages = %d/%d, want 1/1", extraction.NumPages, len(extraction.Pages))
	}
	if extraction.Info.Title != "Attention Is All You Need" {
		t.Fatalf("title = %q", extraction.Info.Title)
	}
	if extraction.Info.Subject != "NIPS 2017" {
		t.Fatalf("subject = %q", extraction.Info.Subject)
	}
	if extraction.FirstPageText == "" {
		t.Fatal("first page text is empty")
	}
	if doi := ExtractDOI(extraction.FirstPageText); doi != "10.5555/3295222.3295349" {
		t.Fatalf("DOI = %q", doi)
	}
}

func TestExtractPDFHonoursMaxPages(t *testing.T) {
	path := writeTestPDF(t, "First page", "Second page")

	none, err := ExtractPDF(path, 0)
	if err != nil {
		t.Fatal(err)
	}
	if none.NumPages != 2 || len(none.Pages) != 0 || none.FirstPageText != "" {
		t.Fatalf("maxPages=0: numPages=%d pages=%d first=%q",
			none.NumPages, len(none.Pages), none.FirstPageText)
	}

	one, err := ExtractPDF(path, 1)
	if err != nil {
		t.Fatal(err)
	}
	if len(one.Pages) != 1 ||
		!strings.Contains(strings.Join(strings.Fields(one.FirstPageText), ""), "Firstpage") {
		t.Fatalf("maxPages=1: pages=%d first=%q", len(one.Pages), one.FirstPageText)
	}

	all, err := ExtractPDF(path, 99)
	if err != nil {
		t.Fatal(err)
	}
	if len(all.Pages) != 2 {
		t.Fatalf("maxPages=99: pages=%d", len(all.Pages))
	}
	for index, text := range all.Pages {
		want := []string{"Firstpage", "Secondpage"}[index]
		if !strings.Contains(strings.Join(strings.Fields(text), ""), want) {
			t.Fatalf("page %d = %q", index+1, text)
		}
	}
}

func writeTestPDF(t *testing.T, pages ...string) string {
	t.Helper()
	var out bytes.Buffer
	out.WriteString("%PDF-1.4\n")
	offsets := map[int]int{}
	writeObject := func(id int, body string) {
		offsets[id] = out.Len()
		fmt.Fprintf(&out, "%d 0 obj\n%s\nendobj\n", id, body)
	}

	kids := make([]string, 0, len(pages))
	for index := range pages {
		kids = append(kids, fmt.Sprintf("%d 0 R", 3+index*2))
	}
	writeObject(1, "<< /Type /Catalog /Pages 2 0 R >>")
	writeObject(2, fmt.Sprintf("<< /Type /Pages /Kids [%s] /Count %d >>",
		strings.Join(kids, " "), len(pages)))
	for index, text := range pages {
		pageID := 3 + index*2
		contentID := pageID + 1
		writeObject(pageID, fmt.Sprintf(
			"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "+
				"/Resources << /Font << /F1 %d 0 R >> >> /Contents %d 0 R >>",
			7, contentID))
		stream := fmt.Sprintf("BT /F1 12 Tf 72 720 Td (%s) Tj ET", text)
		writeObject(contentID, fmt.Sprintf("<< /Length %d >>\nstream\n%s\nendstream",
			len(stream), stream))
	}
	writeObject(7, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")

	xref := out.Len()
	fmt.Fprintf(&out, "xref\n0 8\n0000000000 65535 f \n")
	for id := 1; id <= 7; id++ {
		fmt.Fprintf(&out, "%010d 00000 n \n", offsets[id])
	}
	fmt.Fprintf(&out, "trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", xref)

	path := filepath.Join(t.TempDir(), "multiple-pages.pdf")
	if err := os.WriteFile(path, out.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestRecognizeFallsBackWhenCrossrefIsUnavailable(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "offline", http.StatusBadGateway)
	}))
	defer server.Close()

	oldCrossref := CrossrefBaseURL
	oldTimeout := RecognizerTimeout
	CrossrefBaseURL = server.URL + "/"
	RecognizerTimeout = time.Second
	t.Cleanup(func() {
		CrossrefBaseURL = oldCrossref
		RecognizerTimeout = oldTimeout
	})

	sample := filepath.Join("..", "..", "..", "test", "fixtures", "sample.pdf")
	extraction, err := ExtractPDF(sample, 3)
	if err != nil {
		t.Fatal(err)
	}
	source, mapped := Recognize(context.Background(), extraction)
	if source != "fallback" {
		t.Fatalf("source = %q, want fallback", source)
	}
	if mapped.ItemType != "document" {
		t.Fatalf("itemType = %q", mapped.ItemType)
	}
	if mapped.Fields["title"] != "Attention Is All You Need" {
		t.Fatalf("title = %q", mapped.Fields["title"])
	}
	if mapped.Fields["DOI"] != "10.5555/3295222.3295349" {
		t.Fatalf("DOI = %q", mapped.Fields["DOI"])
	}
	if len(mapped.Creators) != 1 || mapped.Creators[0].LastName != "al" {
		t.Fatalf("creators = %+v", mapped.Creators)
	}
}

func TestFetchAndMapCrossref(t *testing.T) {
	payload := `{"message":{
      "title":["Information &amp; Management"],
      "container-title":["Information &amp; Management"],
      "volume":"59","issue":"3","page":"103-120",
      "DOI":"10.1016/j.im.2022.103600",
      "URL":"https://doi.org/10.1016/j.im.2022.103600",
      "language":"en","publisher":"Elsevier",
      "abstract":"<jats:p>Abstract</jats:p>",
      "ISSN":["0378-7206"],
      "type":"journal-article",
      "author":[{"given":"Ada","family":"Lovelace"},{"family":"Institute"}],
      "published-print":{"date-parts":[[2022,6,1]]}
    }}`
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if got := r.Header.Get("User-Agent"); got == "" {
			t.Error("missing User-Agent")
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(payload))
	}))
	defer server.Close()

	oldURL := CrossrefBaseURL
	oldTimeout := RecognizerTimeout
	CrossrefBaseURL = server.URL + "/works/"
	RecognizerTimeout = time.Second
	t.Cleanup(func() {
		CrossrefBaseURL = oldURL
		RecognizerTimeout = oldTimeout
	})

	message, err := FetchCrossref(context.Background(), "10.1016/j.im.2022.103600")
	if err != nil {
		t.Fatal(err)
	}
	mapped := MapCrossref(message)
	if mapped.ItemType != "journalArticle" {
		t.Fatalf("itemType = %q", mapped.ItemType)
	}
	want := map[string]string{
		"title": "Information & Management", "publicationTitle": "Information & Management",
		"volume": "59", "issue": "3", "pages": "103-120", "date": "2022",
		"DOI": "10.1016/j.im.2022.103600", "ISSN": "0378-7206",
		"url": "https://doi.org/10.1016/j.im.2022.103600", "language": "en",
		"publisher": "Elsevier", "abstractNote": "<jats:p>Abstract</jats:p>",
	}
	for field, value := range want {
		if mapped.Fields[field] != value {
			t.Errorf("%s = %q, want %q", field, mapped.Fields[field], value)
		}
	}
	if len(mapped.Creators) != 1 || mapped.Creators[0].FirstName != "Ada" ||
		mapped.Creators[0].LastName != "Lovelace" {
		t.Fatalf("creators = %+v", mapped.Creators)
	}
}

func TestIdentifierExtractionAndMappings(t *testing.T) {
	if got := NormalizeDOI(" https://doi.org/10.1000/ABC. "); got != "10.1000/ABC" {
		t.Fatalf("normalize DOI = %q", got)
	}
	if got := ExtractDOI("see https://doi.org/10.1145/3292500.3330701)."); got != "10.1145/3292500.3330701" {
		t.Fatalf("extract DOI = %q", got)
	}
	if got := ExtractArxivID("arXiv:2301.12345v2"); got != "2301.12345v2" {
		t.Fatalf("arXiv id = %q", got)
	}
	if got := ExtractISBN("ISBN 0-306-40615-2"); got != "9780306406157" {
		t.Fatalf("ISBN = %q", got)
	}

	arxiv := MapArxiv(&ArxivEntry{
		ID: "https://arxiv.org/abs/2301.12345v2", Title: "A &amp; B",
		Summary: "Abstract", Published: "2023-01-01T00:00:00Z",
		DOI: "10.1000/test", PDFURL: "https://arxiv.org/pdf/2301.12345v2",
		PrimaryCategory: "cs.DL", Authors: []string{"Ada Lovelace", "Plato"},
	})
	if arxiv.ItemType != "preprint" || arxiv.Fields["title"] != "A & B" ||
		arxiv.Fields["date"] != "2023" || arxiv.Fields["repository"] != "arXiv (cs.DL)" {
		t.Fatalf("mapped arXiv = %+v", arxiv)
	}
	if len(arxiv.Creators) != 2 || arxiv.Creators[1].Name != "Plato" {
		t.Fatalf("arXiv creators = %+v", arxiv.Creators)
	}

	book := MapOpenLibrary(&OpenLibraryEntry{
		Title: "Thinking", Subtitle: "Fast and Slow", PublishDate: "2011",
		NumberOfPages: 499, URL: "https://openlibrary.org/work/1",
	})
	if book.ItemType != "book" || book.Fields["title"] != "Thinking: Fast and Slow" ||
		book.Fields["numPages"] != "499" || book.Fields["date"] != "2011" {
		t.Fatalf("mapped OpenLibrary = %+v", book)
	}

	var message CrossrefMessage
	if err := json.Unmarshal([]byte(`{"type":"book-chapter","title":["Chapter"]}`), &message); err != nil {
		t.Fatal(err)
	}
	if got := MapCrossref(&message).ItemType; got != "bookSection" {
		t.Fatalf("book chapter type = %q", got)
	}
}

func TestNormalizeCompareValueStripsMarkupAndWhitespace(t *testing.T) {
	got := NormalizeCompareValue(" <jats:p>Information&nbsp; &amp; Management</jats:p>\n ")
	if got != "Information &amp; Management" {
		t.Fatalf("normalized = %q", got)
	}
}
