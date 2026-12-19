package llm

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
)

func buildExtractPrompt(markdown, currentItemType, headerFooter string) string {
	hfSection := ""
	if headerFooter != "" {
		hfSection = "\n## 页眉/页脚（出版商印记，含 DOI/期刊名/卷期页/年份/ISSN，优先采用）\n" + headerFooter + "\n"
	}
	return `你是文献元数据抽取专家。从下面全文 Markdown 与页眉/页脚中提取书目元数据，只输出 JSON，不要任何额外文字。

## 当前条目类型（仅供参考，可建议更合适的类型）
` + currentItemType + `
` + hfSection + `
## 全文 Markdown（前部，元数据通常在首页）
` + markdown + `

## 输出格式（只返回 JSON）
{
  "itemType": "journalArticle",
  "itemTypeConfidence": 0.9,
  "fields": {
    "title": "", "abstractNote": "", "publicationTitle": "",
    "volume": "", "issue": "", "pages": "", "date": "",
    "DOI": "", "ISSN": "", "url": "", "language": ""
  },
  "creators": [
    {"lastName": "Smith", "firstName": "John"},
    {"lastName": "Zhang", "firstName": ""},
    {"lastName": "李四", "firstName": ""}
  ],
  "uncertain": ["pages", "ISSN"]
}

## 可选 itemType（只能从中选）
` + strings.Join(extractItemTypes, ", ") + `

## 需提取字段（只输出这些字段名，不要编造）
` + strings.Join(extractTargetFields, ", ") + `

## 规则
- itemType：学术论文→journalArticle；预印本（arXiv 等）→preprint；书籍→book；书章→bookSection；会议论文→conferencePaper；学位论文→thesis；报告→report；无法判断→document。itemTypeConfidence 为 0.0-1.0。
- fields：只填能从全文/页眉页脚确认的字段，未出现的留空字符串。
  - publicationTitle：真实期刊/出版物全名（页眉中常有，优先采用），不要写"待归档"。
  - date：通常只存年份（如 "2023"），页眉/页脚中的年份优先。
  - DOI：格式 "10.1234/xxx"，不带 URL 前缀；页脚 "https://doi.org/..." 是论文自身 DOI。
  - volume/issue/pages：页眉期刊行常含卷期页（如 "Information and Organization 29 (2019) 100250" → volume=29, pages=100250）。pages 格式如 "1-25"。
- creators：按全文出现顺序列出**全部作者，不要省略，至少前 10 位**。西方人名 lastName=姓、firstName=名（如 John Smith → firstName=John, lastName=Smith）；中文/单字段姓名 lastName=全名、firstName 留空。无作者输出空数组。
- uncertain：你没把握的字段名数组（对应 confidence 低于 0.8）；有把握的不要列入。
- 所有值必须是纯文本，不要含 XML/HTML 标签、Markdown 标记（# ** _ 等）、引号或解释性文字。`
}

func parseJSONObject(text string) (map[string]any, error) {
	if strings.TrimSpace(text) == "" {
		return nil, fmt.Errorf("LLM 返回为空")
	}
	var direct map[string]any
	if err := json.Unmarshal([]byte(text), &direct); err == nil {
		return direct, nil
	}
	start := strings.Index(text, "{")
	end := strings.LastIndex(text, "}")
	if start >= 0 && end > start {
		var parsed map[string]any
		if err := json.Unmarshal([]byte(text[start:end+1]), &parsed); err == nil {
			return parsed, nil
		}
	}
	return nil, fmt.Errorf("无法从 LLM 响应中解析 JSON")
}

func cleanFieldValue(value string) string {
	value = strings.TrimSpace(value)
	value = htmlTag.ReplaceAllString(value, "")
	value = markdownHeading.ReplaceAllString(value, "")
	value = strings.ReplaceAll(value, "**", "")
	value = strings.ReplaceAll(value, "__", "")
	value = surroundQuotes.ReplaceAllString(value, "")
	return strings.Join(strings.Fields(value), " ")
}

func cleanCreatorName(value string) string {
	value = strings.TrimSpace(value)
	value = htmlTag.ReplaceAllString(value, "")
	value = markdownHeading.ReplaceAllString(value, "")
	value = strings.ReplaceAll(value, "**", "")
	value = strings.ReplaceAll(value, "__", "")
	value = surroundQuotes.ReplaceAllString(value, "")
	value = creatorSuffix.ReplaceAllString(value, "")
	return strings.Join(strings.Fields(value), " ")
}

func trimMarkdownForMetadata(markdown string, maxChars int) string {
	if maxChars <= 0 {
		return ""
	}
	if len([]rune(markdown)) <= maxChars {
		if match := markdownReferences.FindStringIndex(markdown); match != nil && match[0] > 800 {
			return strings.TrimSpace(markdown[:match[0]])
		}
		return markdown
	}
	head := truncateRunes(markdown, maxChars)
	if match := markdownReferences.FindStringIndex(head); match != nil && match[0] > 800 {
		return strings.TrimSpace(head[:match[0]])
	}
	return head
}

func truncateRunes(value string, limit int) string {
	if limit <= 0 {
		return ""
	}
	runes := []rune(value)
	if len(runes) <= limit {
		return value
	}
	return string(runes[:limit])
}

func fallbackAuthors(markdown string) []Creator {
	head := truncateRunes(markdown, 4000)
	lines := []string{}
	for _, line := range strings.Split(head, "\n") {
		if trimmed := strings.TrimSpace(line); trimmed != "" {
			lines = append(lines, trimmed)
		}
	}
	start := 0
	for i := 0; i < len(lines) && i < 25; i++ {
		if fallbackHeading.MatchString(lines[i]) {
			start = i + 1
			break
		}
	}
	end := start + 6
	if end > len(lines) {
		end = len(lines)
	}
	candidates := strings.Join(lines[start:end], " ")
	stop := map[string]bool{
		"Abstract": true, "Introduction": true, "Keywords": true, "Summary": true,
		"Contents": true, "摘要": true, "关键词": true, "引言": true, "目录": true,
		"作者": true, "通讯": true,
	}
	out := []Creator{}
	for _, full := range fallbackName.FindAllString(candidates, -1) {
		firstWord := strings.Fields(full)[0]
		if stop[full] || stop[firstWord] {
			continue
		}
		parts := strings.Split(full, " ")
		out = append(out, Creator{
			FirstName: strings.Join(parts[:len(parts)-1], " "),
			LastName:  parts[len(parts)-1], CreatorType: "author", FieldMode: 0,
			Confidence: 0.5,
		})
		if len(out) >= 10 {
			break
		}
	}
	return out
}

func NormalizeJournalName(raw string, journals []string) string {
	if raw == "" {
		return ""
	}
	normalize := func(value string) string {
		value = strings.ToLower(strings.TrimSpace(value))
		value = thePrefix.ReplaceAllString(value, "")
		value = strings.ReplaceAll(value, "&", "and")
		return strings.Join(strings.Fields(value), " ")
	}
	target := normalize(raw)
	for _, canonical := range journals {
		if normalize(canonical) == target {
			return canonical
		}
	}
	return ""
}

func clamp01(value float64) float64 {
	if value < 0 {
		return 0
	}
	if value > 1 {
		return 1
	}
	return value
}

func computeOverall(fields []Field, creators []Creator, itemTypeConfidence float64) float64 {
	titleScore := 0.0
	for _, field := range fields {
		if field.Field == "title" {
			titleScore = field.Confidence
			break
		}
	}
	creatorAvg := 0.0
	if len(creators) > 0 {
		for _, creator := range creators {
			creatorAvg += creator.Confidence
		}
		creatorAvg /= float64(len(creators))
	}
	fieldAvg := 0.0
	if len(fields) > 0 {
		for _, field := range fields {
			fieldAvg += field.Confidence
		}
		fieldAvg /= float64(len(fields))
	}
	if len(fields) == 0 && len(creators) == 0 {
		return itemTypeConfidence
	}
	return clamp01(titleScore*0.4 + creatorAvg*0.3 + fieldAvg*0.3)
}

func anyString(value any) string {
	switch typed := value.(type) {
	case nil:
		return ""
	case string:
		return typed
	case float64:
		return strconv.FormatFloat(typed, 'f', -1, 64)
	case bool:
		return strconv.FormatBool(typed)
	default:
		raw, _ := json.Marshal(typed)
		return string(raw)
	}
}
