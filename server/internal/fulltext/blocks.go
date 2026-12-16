package fulltext

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"path"
	"strings"
)

// Block is the projection consumed by the reader and metadata extraction.
type Block struct {
	Type          string   `json:"type"`
	PageIdx       *int     `json:"page_idx"`
	Text          string   `json:"text"`
	TextLevel     *int     `json:"text_level"`
	ImagePath     string   `json:"img_path"`
	ImageCaption  []string `json:"image_caption"`
	ImageFootnote []string `json:"image_footnote"`
	TableCaption  []string `json:"table_caption"`
	TableBody     *string  `json:"table_body"`
}

func PickList(names []string, v2 bool) string {
	filename := "content_list.json"
	if v2 {
		filename = "content_list_v2.json"
	}
	var primary, secondary string
	for _, name := range names {
		base := path.Base(name)
		var target *string
		switch {
		case base == filename:
			target = &primary
		case strings.HasSuffix(base, "_"+filename):
			target = &secondary
		default:
			continue
		}
		if *target == "" || strings.Count(name, "/") < strings.Count(*target, "/") {
			*target = name
		}
	}
	if primary != "" {
		return primary
	}
	return secondary
}

type span struct {
	Type    string `json:"type"`
	Content string `json:"content"`
}

type pageBlock struct {
	Type    string                     `json:"type"`
	BBox    json.RawMessage            `json:"bbox"`
	Content map[string]json.RawMessage `json:"content"`
}

func renderSpans(spans []span) (string, error) {
	var text strings.Builder
	for _, s := range spans {
		switch s.Type {
		case "equation_inline":
			text.WriteString("$" + s.Content + "$ ")
		case "text":
			for i, r := range s.Content {
				marker := i == 0 && strings.ContainsRune("+-#", r) && strings.HasPrefix(s.Content[1:], " ")
				escaped := i > 0 && s.Content[i-1] == '\\'
				if marker || strings.ContainsRune("*_$`", r) && !escaped {
					text.WriteByte('\\')
				}
				text.WriteRune(r)
			}
		default:
			return "", fmt.Errorf("unsupported MinerU inline type %q", s.Type)
		}
	}
	return strings.TrimSpace(text.String()), nil
}

// Adjacent text spans are distinct caption lines. Inline math belongs to
// its surrounding line, including the space after the closing delimiter.
func captionLines(raw json.RawMessage) ([]string, error) {
	var spans []span
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &spans); err != nil {
			return nil, err
		}
	}
	lines := []string{}
	for start := 0; start < len(spans); {
		end := start + 1
		for end < len(spans) && (spans[end-1].Type != "text" || spans[end].Type != "text") {
			end++
		}
		text, err := renderSpans(spans[start:end])
		if err != nil {
			return nil, err
		}
		lines = append(lines, text)
		start = end
	}
	return lines, nil
}

func (b pageBlock) project(page int) (map[string]any, error) {
	t, c := b.Type, b.Content
	if t == "" || c == nil {
		return nil, errors.New("invalid MinerU block")
	}
	out := map[string]any{"type": t, "page_idx": page, "bbox": b.BBox}
	switch t {
	case "image", "chart", "table":
		var source struct {
			Path string `json:"path"`
		}
		if len(c["image_source"]) > 0 {
			if err := json.Unmarshal(c["image_source"], &source); err != nil {
				return nil, err
			}
		}
		if source.Path == "images/" {
			source.Path = ""
		}
		out["img_path"] = source.Path
		for _, field := range []string{t + "_caption", t + "_footnote"} {
			lines, err := captionLines(c[field])
			if err != nil {
				return nil, err
			}
			out[field] = lines
		}
		if t == "table" {
			out["table_body"] = c["html"]
		} else {
			out["content"] = c["content"]
		}
	case "equation_interline":
		var latex string
		if err := json.Unmarshal(c["math_content"], &latex); err != nil {
			return nil, err
		}
		out["type"], out["text"], out["text_format"] = "equation", "$$\n"+latex+"\n$$", c["math_type"]
	case "list":
		var kind string
		var items []struct {
			Content []span `json:"item_content"`
		}
		if err := json.Unmarshal(c["list_type"], &kind); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(c["list_items"], &items); err != nil {
			return nil, err
		}
		lines := make([]string, 0, len(items))
		for _, item := range items {
			text, err := renderSpans(item.Content)
			if err != nil {
				return nil, err
			}
			lines = append(lines, text)
		}
		if kind == "reference_list" {
			out["type"], out["text"] = "ref_text", strings.Join(lines, "\n")
		} else {
			out["sub_type"], out["list_items"] = kind, lines
		}
	default:
		switch t {
		case "title":
			out["type"], out["text_level"] = "text", c["level"]
		case "paragraph":
			out["type"] = "text"
		case "page_header":
			out["type"] = "header"
		case "page_footer":
			out["type"] = "footer"
		case "page_aside_text":
			out["type"] = "aside_text"
		}
		var spans []span
		if raw, ok := c[t+"_content"]; ok {
			if err := json.Unmarshal(raw, &spans); err != nil {
				return nil, err
			}
			text, err := renderSpans(spans)
			if err != nil {
				return nil, err
			}
			out["text"] = text
		} else {
			out["content"] = c
		}
	}
	return out, nil
}

// ProjectV2 preserves one output block per input block, so reference lists
// cannot silently change the numbering of every subsequent public entry.
func ProjectV2(raw []byte) ([]byte, error) {
	var pages [][]pageBlock
	if err := json.Unmarshal(raw, &pages); err != nil {
		return nil, err
	}
	if pages == nil {
		return nil, errors.New("expected MinerU pages")
	}
	blocks := make([]map[string]any, 0)
	for page, rows := range pages {
		if rows == nil {
			return nil, errors.New("invalid MinerU page")
		}
		for _, row := range rows {
			block, err := row.project(page)
			if err != nil {
				return nil, err
			}
			blocks = append(blocks, block)
		}
	}
	return json.Marshal(blocks)
}

func DecodeBlocks(name string, raw []byte) ([]Block, error) {
	if strings.HasSuffix(name, "content_list_v2.json") {
		var err error
		raw, err = ProjectV2(raw)
		if err != nil {
			return nil, err
		}
	}
	var result []Block
	if err := json.Unmarshal(raw, &result); err != nil {
		return nil, err
	}
	if result == nil {
		return nil, errors.New("expected MinerU blocks")
	}
	return result, nil
}

// Compare all legacy fields (including bbox, order, caption boundaries and
// nested table HTML), ignoring only JSON object key order and whitespace.
func equivalentLists(v1, v2 []byte) bool {
	projected, err := ProjectV2(v2)
	if err != nil {
		return false
	}
	var legacy []map[string]any
	if json.Unmarshal(v1, &legacy) != nil {
		return false
	}
	canonical, err := json.Marshal(legacy)
	return err == nil && bytes.Equal(canonical, projected)
}
