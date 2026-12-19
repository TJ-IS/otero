package llm

import (
	"context"
	"fmt"
	"strings"

	"github.com/TJ-IS/otero-go/internal/store"
)

func (s Service) Extract(ctx context.Context, key string) (*Extraction, error) {
	if !s.Client.Configured() {
		return nil, fmt.Errorf("未配置 OPENAI_API_KEY")
	}
	item, err := s.DB.GetInternalItemByKey(ctx, key)
	if err != nil {
		return nil, err
	}
	markdown, err := s.Markdown(ctx, item.Key)
	if err != nil {
		return nil, err
	}
	currentType := item.ItemType
	if currentType == "" {
		currentType = "document"
	}
	trimmedMarkdown := trimMarkdownForMetadata(markdown, s.Config.MaxMarkdownChars)
	headerFooter, regexDOI, err := s.HeaderFooter(ctx, item.Key)
	if err != nil {
		s.Log.Warn("read header/footer metadata", "key", item.Key, "err", err)
	}
	userPrompt := buildExtractPrompt(trimmedMarkdown, currentType, headerFooter)
	content, err := s.Client.CompleteJSON(ctx,
		"你是文献元数据抽取助手，只输出 JSON，不输出任何其他内容。", userPrompt)
	if err != nil {
		return nil, err
	}
	parsed, err := parseJSONObject(content)
	if err != nil {
		return nil, err
	}

	suggestedType := "document"
	if raw := anyString(parsed["itemType"]); raw != "" && containsString(extractItemTypes, raw) {
		suggestedType = raw
	} else if raw := anyString(parsed["suggestedItemType"]); raw != "" && containsString(extractItemTypes, raw) {
		suggestedType = raw
	}
	fieldsMap, _ := parsed["fields"].(map[string]any)
	hasTitleOrDOI := anyString(fieldsMap["title"]) != "" || anyString(fieldsMap["DOI"]) != ""
	itemTypeConfidence := 0.5
	if hasTitleOrDOI {
		itemTypeConfidence = 0.9
	}
	if raw, ok := parsed["itemTypeConfidence"].(float64); ok && raw != 0 {
		itemTypeConfidence = clamp01(raw)
	}
	uncertain := map[string]bool{}
	if values, ok := parsed["uncertain"].([]any); ok {
		for _, value := range values {
			uncertain[anyString(value)] = true
		}
	}

	fields := []Field{}
	for _, name := range extractTargetFields {
		raw := anyString(fieldsMap[name])
		if raw == "" {
			continue
		}
		value := cleanFieldValue(raw)
		if value == "" {
			continue
		}
		confidence := 0.9
		if uncertain[name] {
			confidence = 0.5
		}
		fields = append(fields, Field{Field: name, Value: value, Confidence: confidence})
	}
	if regexDOI != "" {
		found := false
		for i := range fields {
			if fields[i].Field == "DOI" {
				fields[i].Value = regexDOI
				if fields[i].Confidence < 0.95 {
					fields[i].Confidence = 0.95
				}
				if !strings.Contains(fields[i].Reason, "页脚正则提取") {
					if fields[i].Reason != "" {
						fields[i].Reason += " "
					}
					fields[i].Reason += "页脚正则提取 DOI（权威）"
				}
				found = true
				break
			}
		}
		if !found {
			fields = append(fields, Field{
				Field: "DOI", Value: regexDOI, Confidence: 0.95, Reason: "页脚正则提取 DOI",
			})
		}
	}
	for i := range fields {
		if fields[i].Field != "publicationTitle" || fields[i].Value == "" {
			continue
		}
		if canonical := NormalizeJournalName(fields[i].Value, store.CurrentScope(ctx).Names()); canonical != "" && canonical != fields[i].Value {
			fields[i].Value = canonical
			if !strings.Contains(fields[i].Reason, "规范化") {
				if fields[i].Reason != "" {
					fields[i].Reason += " "
				}
				fields[i].Reason += "期刊名规范化为白名单标准写法"
			}
		}
	}

	creators := []Creator{}
	if values, ok := parsed["creators"].([]any); ok {
		for i, raw := range values {
			creatorMap, _ := raw.(map[string]any)
			firstName := cleanCreatorName(anyString(creatorMap["firstName"]))
			if firstName == "" {
				firstName = cleanCreatorName(anyString(creatorMap["f"]))
			}
			lastName := cleanCreatorName(anyString(creatorMap["lastName"]))
			if lastName == "" {
				lastName = cleanCreatorName(anyString(creatorMap["l"]))
			}
			if firstName == "" && lastName == "" {
				continue
			}
			fieldMode := 0
			if firstName == "" {
				fieldMode = 1
			}
			if rawMode, ok := creatorMap["fieldMode"].(float64); ok {
				fieldMode = int(rawMode)
			}
			creatorType := anyString(creatorMap["creatorType"])
			if creatorType == "" {
				creatorType = "author"
			}
			creators = append(creators, Creator{
				FirstName: firstName, LastName: lastName, CreatorType: creatorType,
				FieldMode: fieldMode, OrderIndex: i, Confidence: 0.9,
			})
		}
	}
	if len(creators) == 0 {
		creators = fallbackAuthors(trimmedMarkdown)
		for i := range creators {
			creators[i].OrderIndex = i
		}
	}
	return &Extraction{
		SuggestedItemType: suggestedType, ItemTypeConfidence: itemTypeConfidence,
		Fields: fields, Creators: creators,
		OverallConfidence: computeOverall(fields, creators, itemTypeConfidence),
		CurrentItemType:   currentType,
		Debug: extractDebug{
			Model: s.Config.Model, UserPrompt: userPrompt, RawResponse: content,
			MarkdownChars: len([]rune(trimmedMarkdown)),
		},
	}, nil
}

func containsString(values []string, needle string) bool {
	for _, value := range values {
		if value == needle {
			return true
		}
	}
	return false
}
