package llm

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/TJ-IS/otero-go/internal/metadata"
	"github.com/TJ-IS/otero-go/internal/store"
)

func buildCalibrationPrompt(
	itemType string, fields *store.OrderedObject, creators []store.Creator,
	allowedFields []string, markdown string, journals []string,
) string {
	type creatorShape struct {
		Index       int    `json:"index"`
		FirstName   string `json:"firstName"`
		LastName    string `json:"lastName"`
		CreatorType string `json:"creatorType"`
		FieldMode   int    `json:"fieldMode"`
	}
	currentCreators := make([]creatorShape, 0, len(creators))
	for i, creator := range creators {
		currentCreators = append(currentCreators, creatorShape{
			Index: i, FirstName: creator.FirstName, LastName: creator.LastName,
			CreatorType: metadata.CreatorTypeOrAuthor(creator.CreatorType), FieldMode: creator.FieldMode,
		})
	}
	meta := struct {
		ItemType string               `json:"itemType"`
		Fields   *store.OrderedObject `json:"fields"`
		Creators []creatorShape       `json:"creators"`
	}{itemType, fields, currentCreators}
	metaJSON, _ := json.MarshalIndent(meta, "", "  ")

	allowedLines := make([]string, 0, len(journals)+1)
	for _, journal := range journals {
		allowedLines = append(allowedLines, "  - "+journal)
	}
	allowedLines = append(allowedLines, "  - "+store.Unfiled)
	return `你是一名文献元数据校对专家。下面给出从一篇 PDF 全文中解析出的 Markdown 内容，以及当前数据库里已提取的元数据。请逐字段核对元数据是否与全文内容一致，找出错误、缺失或可补充的字段。

## 当前条目类型
` + itemType + `

## 该类型允许的字段名（仅可对这些字段给出建议）
` + strings.Join(allowedFields, ", ") + `

## 当前已提取的元数据（JSON）
` + string(metaJSON) + `

## 全文 Markdown（截取前部，元数据通常在首页）
<fulltext>
` + markdown + `
</fulltext>

## 任务
请对比全文内容与当前元数据，对每个**允许字段**和**每位作者**给出判断。只返回 JSON，不要任何额外文字。

## 输出 JSON schema
{
  "overallAccuracy": "high|medium|low",
  "fields": [
    {
      "field": "字段名",
      "current": "当前值或空字符串",
      "suggested": "建议值或空字符串",
      "confidence": 0.0到1.0的浮点数,
      "status": "correct|incorrect|missing|extra",
      "reason": "一句话理由（中文）"
    }
  ],
  "creators": [
    {
      "index": 0,
      "current": {"firstName":"","lastName":"","creatorType":"author"},
      "suggested": {"firstName":"","lastName":"","creatorType":"author"},
      "confidence": 0.0到1.0,
      "status": "correct|incorrect|missing",
      "reason": "一句话理由（中文）"
    }
  ]
}

## 规则
- status 含义：correct=当前值正确；incorrect=当前值有误应改为 suggested；missing=当前为空应补 suggested；extra=当前值多余建议清空（suggested 留空）。
- 只对允许字段列表里的字段输出；不要编造字段名。
- 期刊字段名是 publicationTitle（不是 journal/publicationName）。日期字段是 date（通常只存年份）。DOI 字段名是 DOI（大写）。
- publicationTitle 的 suggested 必须是当前范围内的期刊之一，或字符串"` + store.Unfiled + `"（当全文无法确认属于其中任何一本时使用"` + store.Unfiled + `"）。允许值列表：
` + strings.Join(allowedLines, "\n") + `
- 若当前 DOI 字段为空（缺失），publicationTitle 的 suggested 必须为"` + store.Unfiled + `"，不得建议任何期刊。
- 作者：若全文未提及或无法判断，status=correct 且 suggested 与 current 相同。
- 若全文内容不足以判断某字段，confidence 设低（<0.5）并在 reason 注明"全文未明确"。
- suggested 必须是可直接写入数据库的最终值，不要含解释性文字。
- current 必须如实反映上面给出的当前元数据值。`
}

func constrainCalibrationFields(
	fieldValues []any, allowed, allowedTitles map[string]bool, doiMissing bool,
) []map[string]any {
	fieldsOut := []map[string]any{}
	for _, raw := range fieldValues {
		field, _ := raw.(map[string]any)
		name := anyString(field["field"])
		if !allowed[name] {
			continue
		}
		if name == "publicationTitle" {
			suggested := anyString(field["suggested"])
			current := anyString(field["current"])
			if suggested != "" && !allowedTitles[suggested] {
				field["suggested"] = current
				if current != "" {
					field["status"] = "correct"
				} else {
					field["status"] = "missing"
				}
				reason := "建议值「" + suggested + "」不在当前期刊列表内，已忽略。"
				if existing := anyString(field["reason"]); existing != "" {
					reason += existing
				}
				field["reason"] = strings.TrimSpace(reason)
			} else if doiMissing && suggested != store.Unfiled {
				field["suggested"] = store.Unfiled
				if suggested == current {
					field["status"] = "correct"
				} else {
					field["status"] = "incorrect"
				}
				reason := "DOI 缺失，仅可归入「" + store.Unfiled + "」。"
				if existing := anyString(field["reason"]); existing != "" {
					reason += existing
				}
				field["reason"] = strings.TrimSpace(reason)
			}
		}
		fieldsOut = append(fieldsOut, field)
	}
	return fieldsOut
}

func (s Service) Calibrate(ctx context.Context, item *store.ItemJSON, allowedFields []string, markdown string) (any, error) {
	markdown = truncateRunes(markdown, s.Config.MaxMarkdownChars)
	journals := store.CurrentScope(ctx).Names()
	userPrompt := buildCalibrationPrompt(item.ItemType, item.Fields, item.Creators, allowedFields, markdown, journals)
	content, err := s.Client.CompleteJSON(ctx,
		"你是文献元数据校对助手，只输出 JSON，不输出任何其他内容。", userPrompt)
	if err != nil {
		return nil, err
	}
	parsed, err := parseJSONObject(content)
	if err != nil {
		return nil, err
	}
	doi, _ := item.Fields.Get("DOI")
	doiMissing := strings.TrimSpace(doi) == ""
	fieldValues, _ := parsed["fields"].([]any)
	allowed := map[string]bool{}
	for _, name := range allowedFields {
		allowed[name] = true
	}
	allowedTitles := map[string]bool{store.Unfiled: true}
	for _, journal := range journals {
		allowedTitles[journal] = true
	}
	fieldsOut := constrainCalibrationFields(fieldValues, allowed, allowedTitles, doiMissing)
	creatorsOut, _ := parsed["creators"].([]any)
	if creatorsOut == nil {
		creatorsOut = []any{}
	}
	return struct {
		OverallAccuracy string           `json:"overallAccuracy"`
		Fields          []map[string]any `json:"fields"`
		Creators        []any            `json:"creators"`
		ItemType        string           `json:"itemType"`
		Debug           struct {
			Model         string `json:"model"`
			SystemPrompt  string `json:"systemPrompt"`
			UserPrompt    string `json:"userPrompt"`
			RawResponse   string `json:"rawResponse"`
			MarkdownChars int    `json:"markdownChars"`
		} `json:"debug"`
	}{
		OverallAccuracy: func() string {
			if value := anyString(parsed["overallAccuracy"]); value != "" {
				return value
			}
			return "unknown"
		}(),
		Fields:   fieldsOut,
		Creators: creatorsOut,
		ItemType: item.ItemType,
		Debug: struct {
			Model         string `json:"model"`
			SystemPrompt  string `json:"systemPrompt"`
			UserPrompt    string `json:"userPrompt"`
			RawResponse   string `json:"rawResponse"`
			MarkdownChars int    `json:"markdownChars"`
		}{
			Model:        s.Config.Model,
			SystemPrompt: "你是文献元数据校对助手，只输出 JSON，不输出任何其他内容。",
			UserPrompt:   userPrompt, RawResponse: content, MarkdownChars: len([]rune(markdown)),
		},
	}, nil
}
