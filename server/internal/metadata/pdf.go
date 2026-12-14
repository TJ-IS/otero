package metadata

import (
	"bytes"
	"fmt"
	"os"
	"regexp"
	"strings"

	"rsc.io/pdf"
)

// ExtractPDF ports pdfParser.extractPdf() using rsc.io/pdf.
func ExtractPDF(path string, maxPages int) (extraction PDFExtraction, err error) {
	defer func() {
		if recovered := recover(); recovered != nil {
			err = fmt.Errorf("parse pdf: %v", recovered)
		}
	}()
	reader, err := pdf.Open(path)
	if err != nil {
		return extractPDFFallback(path, maxPages)
	}
	extraction.NumPages = reader.NumPage()
	extraction.Pages = []string{}
	extraction.Info = readPDFInfo(reader)

	limit := maxPages
	if limit < 0 {
		limit = 0
	}
	if limit > extraction.NumPages {
		limit = extraction.NumPages
	}
	for pageNumber := 1; pageNumber <= limit; pageNumber++ {
		text := pdfPageText(reader.Page(pageNumber))
		extraction.Pages = append(extraction.Pages, text)
		if pageNumber == 1 {
			extraction.FirstPageText = text
		}
	}
	return extraction, nil
}

var pageObjectPattern = regexp.MustCompile(`/Type\s*/Page\b`)

// extractPDFFallback handles small or hand-authored PDFs that omit a valid
// cross-reference table. pdfjs (the Node implementation) recovers these
// heuristically; rsc.io/pdf is strict, so recover the two fields Otero needs
// directly from PDF literal strings and content-stream text operators.
func extractPDFFallback(path string, maxPages int) (PDFExtraction, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return PDFExtraction{}, err
	}
	info := readPDFInfoFallback(data)
	text := extractPDFTextFallback(data)
	numPages := len(pageObjectPattern.FindAll(data, -1))
	if numPages == 0 {
		numPages = 1
	}
	limit := maxPages
	if limit < 0 {
		limit = 0
	}
	if limit > numPages {
		limit = numPages
	}
	pages := make([]string, 0, limit)
	for index := 0; index < limit; index++ {
		if index == 0 {
			pages = append(pages, text)
		} else {
			pages = append(pages, "")
		}
	}
	return PDFExtraction{
		Info: info, FirstPageText: text, Pages: pages, NumPages: numPages,
	}, nil
}

func readPDFInfoFallback(data []byte) PDFInfo {
	read := func(keys ...string) string {
		for _, key := range keys {
			needle := []byte("/" + key)
			offset := 0
			for {
				index := bytes.Index(data[offset:], needle)
				if index < 0 {
					break
				}
				index += offset + len(needle)
				for index < len(data) && (data[index] == ' ' || data[index] == '\t' ||
					data[index] == '\r' || data[index] == '\n') {
					index++
				}
				if index < len(data) && data[index] == '(' {
					if value, _, ok := parsePDFLiteral(data, index); ok {
						if value = strings.TrimSpace(value); value != "" {
							return value
						}
					}
				}
				offset = index
				if offset >= len(data) {
					break
				}
			}
		}
		return ""
	}
	return PDFInfo{
		Title: read("Title"), Author: read("Author"), Subject: read("Subject"),
		Keywords: read("Keywords"), Creator: read("Creator"), Producer: read("Producer"),
		CreationDate: read("CreationDate"), ModDate: read("ModDate"),
		DOI: read("DOI", "doi"), ISBN: read("ISBN", "isbn"),
	}
}

func extractPDFTextFallback(data []byte) string {
	parts := []string{}
	for index := 0; index < len(data); index++ {
		if data[index] != '(' {
			continue
		}
		value, end, ok := parsePDFLiteral(data, index)
		if !ok {
			continue
		}
		lookahead := end
		for lookahead < len(data) && (data[lookahead] == ' ' || data[lookahead] == '\t' ||
			data[lookahead] == '\r' || data[lookahead] == '\n') {
			lookahead++
		}
		operatorEnd := lookahead + 2
		if operatorEnd <= len(data) &&
			(string(data[lookahead:operatorEnd]) == "Tj" || string(data[lookahead:operatorEnd]) == "TJ") {
			parts = append(parts, value)
		}
		index = end - 1
	}
	return collapseSpace(strings.Join(parts, " "))
}

func parsePDFLiteral(data []byte, start int) (string, int, bool) {
	if start >= len(data) || data[start] != '(' {
		return "", start, false
	}
	var out strings.Builder
	depth := 1
	for index := start + 1; index < len(data); index++ {
		char := data[index]
		switch char {
		case '\\':
			if index+1 >= len(data) {
				return out.String(), index + 1, true
			}
			index++
			escaped := data[index]
			switch escaped {
			case 'n':
				out.WriteByte('\n')
			case 'r':
				out.WriteByte('\r')
			case 't':
				out.WriteByte('\t')
			case 'b':
				out.WriteByte('\b')
			case 'f':
				out.WriteByte('\f')
			case '(', ')', '\\':
				out.WriteByte(escaped)
			case '\r':
				if index+1 < len(data) && data[index+1] == '\n' {
					index++
				}
			case '\n':
				// Line continuation.
			default:
				if escaped >= '0' && escaped <= '7' {
					value := int(escaped - '0')
					for count := 0; count < 2 && index+1 < len(data) &&
						data[index+1] >= '0' && data[index+1] <= '7'; count++ {
						index++
						value = value*8 + int(data[index]-'0')
					}
					out.WriteByte(byte(value))
				} else {
					out.WriteByte(escaped)
				}
			}
		case '(':
			depth++
			out.WriteByte(char)
		case ')':
			depth--
			if depth == 0 {
				return out.String(), index + 1, true
			}
			out.WriteByte(char)
		default:
			out.WriteByte(char)
		}
	}
	return out.String(), len(data), true
}

func readPDFInfo(reader *pdf.Reader) (info PDFInfo) {
	defer func() {
		_ = recover()
	}()
	value := reader.Trailer().Key("Info")
	if value.IsNull() {
		return info
	}
	text := func(key string) string {
		entry := value.Key(key)
		if entry.IsNull() {
			return ""
		}
		if result := strings.TrimSpace(entry.Text()); result != "" {
			return result
		}
		return strings.TrimSpace(entry.RawString())
	}
	info.Title = text("Title")
	info.Author = text("Author")
	info.Subject = text("Subject")
	info.Keywords = text("Keywords")
	info.Creator = text("Creator")
	info.Producer = text("Producer")
	info.CreationDate = text("CreationDate")
	info.ModDate = text("ModDate")
	info.DOI = text("DOI")
	if info.DOI == "" {
		info.DOI = text("doi")
	}
	info.ISBN = text("ISBN")
	if info.ISBN == "" {
		info.ISBN = text("isbn")
	}
	return info
}

func pdfPageText(page pdf.Page) (text string) {
	defer func() {
		if recover() != nil {
			text = ""
		}
	}()
	content := page.Content()
	parts := make([]string, 0, len(content.Text))
	for _, item := range content.Text {
		if item.S != "" {
			parts = append(parts, item.S)
		}
	}
	return collapseSpace(strings.Join(parts, " "))
}
