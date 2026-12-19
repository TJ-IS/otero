package httpapi

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"strings"

	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
)

type outlineEntry struct {
	ID      string `json:"id"`
	Level   int    `json:"level"`
	Text    string `json:"text"`
	PageIdx int    `json:"pageIdx"`
}

type publisherStamp struct {
	Lines []string `json:"lines"`
	DOI   string   `json:"doi"`
}

type figureEntry struct {
	ID       string  `json:"id"`
	PageIdx  int     `json:"pageIdx"`
	ImageURL *string `json:"imgUrl"`
	Caption  string  `json:"caption"`
	Footnote string  `json:"footnote"`
}

type tableEntry struct {
	ID       string  `json:"id"`
	PageIdx  int     `json:"pageIdx"`
	ImageURL *string `json:"imgUrl"`
	Caption  string  `json:"caption"`
	HTML     *string `json:"html"`
}

type equationEntry struct {
	ID       string  `json:"id"`
	PageIdx  int     `json:"pageIdx"`
	Text     string  `json:"text"`
	ImageURL *string `json:"imgUrl"`
}

type chartEntry struct {
	ID       string  `json:"id"`
	PageIdx  int     `json:"pageIdx"`
	ImageURL *string `json:"imgUrl"`
	Caption  string  `json:"caption"`
}

type textEntry struct {
	ID      string `json:"id"`
	PageIdx int    `json:"pageIdx"`
	Text    string `json:"text"`
}

type structure struct {
	State          string          `json:"state"`
	ItemKey        string          `json:"itemKey"`
	PageCount      int             `json:"pageCount"`
	Outline        []outlineEntry  `json:"outline"`
	PublisherStamp publisherStamp  `json:"publisherStamp"`
	Figures        []figureEntry   `json:"figures"`
	Tables         []tableEntry    `json:"tables"`
	Equations      []equationEntry `json:"equations"`
	Charts         []chartEntry    `json:"charts"`
	References     []textEntry     `json:"references"`
	Footnotes      []textEntry     `json:"footnotes"`
}

func (s *Server) getItemStructure(w http.ResponseWriter, r *http.Request) {
	key := chiURLParam(r, "key")
	item, err := s.store.GetItemByKey(r.Context(), key)
	if err != nil {
		s.writeItemError(w, err, "item not found")
		return
	}
	result := structure{State: "idle", ItemKey: item.Key, Outline: []outlineEntry{}, PublisherStamp: publisherStamp{Lines: []string{}},
		Figures: []figureEntry{}, Tables: []tableEntry{}, Equations: []equationEntry{}, Charts: []chartEntry{}, References: []textEntry{}, Footnotes: []textEntry{}}
	row, err := s.store.FullTextStatus(r.Context(), item.Key)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	if row != nil {
		result.State = row.State
		if row.State == "done" && row.AssetDir != nil && *row.AssetDir != "" {
			if err := s.fillStructure(r, &result); err != nil {
				s.log.Warn("read MinerU content list", "key", item.Key, "err", err)
			}
		}
	}
	if parts := r.URL.Query().Get("parts"); parts != "" {
		fields := map[string]any{
			"outline": result.Outline, "publisherStamp": result.PublisherStamp, "figures": result.Figures,
			"tables": result.Tables, "equations": result.Equations, "charts": result.Charts,
			"references": result.References, "footnotes": result.Footnotes,
		}
		selected := map[string]any{"state": result.State, "itemKey": result.ItemKey, "pageCount": result.PageCount}
		for _, part := range strings.Split(parts, ",") {
			name := strings.TrimSpace(part)
			selected[name] = fields[name]
		}
		writeJSON(w, http.StatusOK, selected)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

var stampDOI = regexp.MustCompile(`(?i)\b10\.\d{4,9}/[^\s)"']+`)

func (s *Server) fillStructure(r *http.Request, result *structure) error {
	blocks, listDir, err := s.content.Blocks(r.Context(), result.ItemKey)
	if err != nil {
		return err
	}
	assetURL := func(value string) *string {
		if value == "" {
			return nil
		}
		clean := strings.TrimPrefix(path.Clean("/"+path.Join(listDir, strings.ReplaceAll(value, `\`, "/"))), "/")
		if !fs.ValidPath(clean) || clean == "." {
			return nil
		}
		path := "/api/attachments/" + result.ItemKey + "/fulltext/" + clean
		if code := store.CurrentScope(r.Context()).Code; code != "ais" {
			path += "?scope=" + url.QueryEscape(code)
		}
		return &path
	}
	seen := make(map[string]bool)
	next := 0
	for _, block := range blocks {
		pageIdx := 0
		if block.PageIdx != nil {
			pageIdx = *block.PageIdx
			result.PageCount = max(result.PageCount, pageIdx+1)
		}
		id := func(prefix string) string {
			value := fmt.Sprintf("%s%d", prefix, next)
			next++
			return value
		}
		switch block.Type {
		case "text":
			if block.TextLevel != nil && block.Text != "" {
				level := *block.TextLevel
				if level == 0 {
					level = 1
				}
				result.Outline = append(result.Outline, outlineEntry{id("o"), level, strings.TrimSpace(block.Text), pageIdx})
			}
		case "header", "footer", "page_header", "page_footer":
			text := strings.TrimSpace(block.Text)
			if text == "" || pageIdx > 1 || seen[text] {
				continue
			}
			seen[text] = true
			result.PublisherStamp.Lines = append(result.PublisherStamp.Lines, text)
			if result.PublisherStamp.DOI == "" {
				result.PublisherStamp.DOI = strings.TrimRight(stampDOI.FindString(text), ".,;")
			}
		case "image", "chart":
			if block.ImagePath == "" {
				continue
			}
			caption := strings.Join(block.ImageCaption, "\n")
			if block.Type == "chart" {
				if block.Text != "" {
					caption = block.Text
				}
				result.Charts = append(result.Charts, chartEntry{id("c"), pageIdx, assetURL(block.ImagePath), caption})
			} else {
				result.Figures = append(result.Figures, figureEntry{id("f"), pageIdx, assetURL(block.ImagePath), caption, strings.Join(block.ImageFootnote, "\n")})
			}
		case "table":
			html := block.TableBody
			if html != nil && *html == "" {
				html = nil
			}
			result.Tables = append(result.Tables, tableEntry{id("t"), pageIdx, assetURL(block.ImagePath), strings.Join(block.TableCaption, "\n"), html})
		case "equation":
			result.Equations = append(result.Equations, equationEntry{id("e"), pageIdx, block.Text, assetURL(block.ImagePath)})
		case "ref_text":
			result.References = append(result.References, textEntry{id("r"), pageIdx, block.Text})
		case "page_footnote", "aside_text":
			result.Footnotes = append(result.Footnotes, textEntry{id("n"), pageIdx, block.Text})
		}
	}
	return nil
}

func (s *Server) getFullTextAsset(w http.ResponseWriter, r *http.Request) {
	key := chiURLParam(r, "key")
	name, err := url.PathUnescape(chiURLParam(r, "*"))
	if err != nil || name == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "path required"})
		return
	}
	if !validFullTextAssetPath(name) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}
	item, err := s.store.GetInternalItemByKey(r.Context(), key)
	if err != nil {
		s.writeItemError(w, err, "not found")
		return
	}
	if !store.InternalItemVisible(r.Context(), item, s.isEditor(r)) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}
	stream, _, err := s.content.Asset(r.Context(), item.Key, name)
	if errors.Is(err, storage.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	defer stream.Close()
	types := map[string]string{".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".bmp": "image/bmp", ".svg": "image/svg+xml", ".json": "application/json", ".md": "text/markdown; charset=utf-8", ".html": "text/html; charset=utf-8"}
	contentType := types[strings.ToLower(path.Ext(name))]
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
	w.Header().Set("Cache-Control", "public, max-age=86400")
	_, _ = io.Copy(w, stream)
}

func validFullTextAssetPath(name string) bool {
	return name != "" && fs.ValidPath(name) && name != "." && !strings.Contains(name, `\`)
}
