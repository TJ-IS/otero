package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/TJ-IS/otero-go/internal/llm"
	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
)

var extractItemTypes = []string{
	"journalArticle", "preprint", "book", "bookSection", "conferencePaper",
	"thesis", "report", "document",
}

var extractTargetFields = []string{
	"title", "abstractNote", "publicationTitle", "volume", "issue", "pages",
	"date", "DOI", "ISSN", "url", "language",
}

type extractField struct {
	Field      string  `json:"field"`
	Value      string  `json:"value"`
	Confidence float64 `json:"confidence"`
	Reason     string  `json:"reason"`
}

type extractCreator struct {
	FirstName   string  `json:"firstName"`
	LastName    string  `json:"lastName"`
	CreatorType string  `json:"creatorType"`
	FieldMode   int     `json:"fieldMode"`
	OrderIndex  int     `json:"orderIndex"`
	Confidence  float64 `json:"confidence"`
}

type extractDebug struct {
	Model         string `json:"model"`
	UserPrompt    string `json:"userPrompt"`
	RawResponse   string `json:"rawResponse"`
	MarkdownChars int    `json:"markdownChars"`
}

type extractResult struct {
	SuggestedItemType  string           `json:"suggestedItemType"`
	ItemTypeConfidence float64          `json:"itemTypeConfidence"`
	Fields             []extractField   `json:"fields"`
	Creators           []extractCreator `json:"creators"`
	OverallConfidence  float64          `json:"overallConfidence"`
	CurrentItemType    string           `json:"currentItemType"`
	Debug              extractDebug     `json:"debug"`
}

type skippedField struct {
	Field      string  `json:"field"`
	Value      string  `json:"value"`
	Confidence float64 `json:"confidence"`
	Reason     string  `json:"reason"`
}

type applyResult struct {
	TypeChanged     bool             `json:"typeChanged"`
	AppliedFields   []extractField   `json:"appliedFields"`
	SkippedFields   []skippedField   `json:"skippedFields"`
	AppliedCreators bool             `json:"appliedCreators"`
	SkippedCreators []extractCreator `json:"skippedCreators"`
}

var (
	markdownReferences = regexp.MustCompile(`(?im)^#{1,6}\s*(references|参考文献|bibliography|works\s+cited|引用文献|refs?)\s*$`)
	doiInFooter        = regexp.MustCompile(`(?i)https?://(?:dx\.)?doi\.org/(10\.\d{4,9}/[^\s)"']+)|(10\.\d{4,9}/[^\s)"']+)`)
	creatorSuffix      = regexp.MustCompile(`[\d,;：:·\s]+$`)
	htmlTag            = regexp.MustCompile(`</?[a-zA-Z][^>]*>`)
	markdownHeading    = regexp.MustCompile(`^#{1,6}\s+`)
	surroundQuotes     = regexp.MustCompile(`^["'“”‘’「『]+|["'“”‘’」』]+$`)
	fallbackName       = regexp.MustCompile(`\b[A-Z][a-z]+(?:[- ][A-Z][a-z]+)+\b`)
	chatYear           = regexp.MustCompile(`\b(1[5-9]|20)\d{2}\b`)
	fallbackHeading    = regexp.MustCompile(`^#{1,3}\s+`)
	thePrefix          = regexp.MustCompile(`^the\s+`)
)

// loadContentListBlocks reads the selected MinerU content_list.json.
func (s *Server) loadContentListBlocks(ctx context.Context, key string) ([]mineruBlock, error) {
	prefix := storage.AssetDirForKey(key)
	names, err := s.objects.List(ctx, prefix)
	if err != nil {
		return nil, err
	}
	selected := pickContentList(names)
	if selected == "" {
		return nil, nil
	}
	stream, _, err := s.objects.Open(ctx, selected)
	if err != nil {
		return nil, err
	}
	defer stream.Close()
	var blocks []mineruBlock
	if err := json.NewDecoder(io.LimitReader(stream, 64<<20)).Decode(&blocks); err != nil {
		return nil, err
	}
	return blocks, nil
}

// readHeaderFooterMetadata ports readHeaderFooterMetadata().
func (s *Server) readHeaderFooterMetadata(ctx context.Context, key string) (string, string, error) {
	blocks, err := s.loadContentListBlocks(ctx, key)
	if err != nil {
		return "", "", err
	}
	seen := map[string]bool{}
	lines := []string{}
	doi := ""
	for _, block := range blocks {
		switch block.Type {
		case "header", "footer", "page_header", "page_footer":
		default:
			continue
		}
		if block.PageIdx != nil && *block.PageIdx > 1 {
			continue
		}
		text := strings.TrimSpace(block.Text)
		if text == "" || seen[text] {
			continue
		}
		seen[text] = true
		lines = append(lines, text)
		if doi == "" {
			if match := doiInFooter.FindStringSubmatch(text); match != nil {
				doi = strings.TrimRight(match[1]+match[2], ".,;")
				doi = strings.TrimSpace(doi)
			}
		}
	}
	return strings.Join(lines, "\n"), doi, nil
}

func (s *Server) extractMarkdown(r *http.Request, key string) (string, error) {
	res, _, ok := s.loadMarkdown(r, key)
	if !ok {
		if res == nil {
			return "", fmt.Errorf("条目未找到")
		}
		return "", fmt.Errorf("请先解析全文后再提取（当前全文状态：%s）", res.State)
	}
	return res.Markdown, nil
}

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

func fallbackAuthors(markdown string) []extractCreator {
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
	out := []extractCreator{}
	for _, full := range fallbackName.FindAllString(candidates, -1) {
		firstWord := strings.Fields(full)[0]
		if stop[full] || stop[firstWord] {
			continue
		}
		parts := strings.Split(full, " ")
		out = append(out, extractCreator{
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

func normalizeJournalName(raw string, journals []string) string {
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

func computeOverall(fields []extractField, creators []extractCreator, itemTypeConfidence float64) float64 {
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

func (s *Server) extractItem(r *http.Request, key string) (*extractResult, error) {
	if !s.llm.Configured() {
		return nil, fmt.Errorf("未配置 OPENAI_API_KEY")
	}
	item, err := s.store.GetInternalItemByKey(r.Context(), key)
	if err != nil {
		return nil, err
	}
	markdown, err := s.extractMarkdown(r, item.Key)
	if err != nil {
		return nil, err
	}
	currentType := item.ItemType
	if currentType == "" {
		currentType = "document"
	}
	trimmedMarkdown := trimMarkdownForMetadata(markdown, s.llmCfg.MaxMarkdownChars)
	headerFooter, regexDOI, err := s.readHeaderFooterMetadata(r.Context(), item.Key)
	if err != nil {
		s.log.Warn("read header/footer metadata", "key", item.Key, "err", err)
	}
	userPrompt := buildExtractPrompt(trimmedMarkdown, currentType, headerFooter)
	content, err := s.llm.CompleteJSON(r.Context(),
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

	fields := []extractField{}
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
		fields = append(fields, extractField{Field: name, Value: value, Confidence: confidence})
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
			fields = append(fields, extractField{
				Field: "DOI", Value: regexDOI, Confidence: 0.95, Reason: "页脚正则提取 DOI",
			})
		}
	}
	for i := range fields {
		if fields[i].Field != "publicationTitle" || fields[i].Value == "" {
			continue
		}
		if canonical := normalizeJournalName(fields[i].Value, store.CurrentScope(r.Context()).Names()); canonical != "" && canonical != fields[i].Value {
			fields[i].Value = canonical
			if !strings.Contains(fields[i].Reason, "规范化") {
				if fields[i].Reason != "" {
					fields[i].Reason += " "
				}
				fields[i].Reason += "期刊名规范化为白名单标准写法"
			}
		}
	}

	creators := []extractCreator{}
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
			creators = append(creators, extractCreator{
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
	return &extractResult{
		SuggestedItemType: suggestedType, ItemTypeConfidence: itemTypeConfidence,
		Fields: fields, Creators: creators,
		OverallConfidence: computeOverall(fields, creators, itemTypeConfidence),
		CurrentItemType:   currentType,
		Debug: extractDebug{
			Model: s.llmCfg.Model, UserPrompt: userPrompt, RawResponse: content,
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

func (s *Server) applyExtraction(
	ctx context.Context, key string, result *extractResult, fieldThreshold, creatorThreshold, typeThreshold float64, overwrite bool,
) (*applyResult, error) {
	item, err := s.store.GetInternalItemByKey(ctx, key)
	if err != nil {
		return nil, err
	}
	scholarly := map[string]bool{
		"journalArticle": true, "preprint": true, "book": true, "bookSection": true,
		"conferencePaper": true, "thesis": true, "report": true,
	}
	var publicationTitle, doi *extractField
	for i := range result.Fields {
		switch result.Fields[i].Field {
		case "publicationTitle":
			publicationTitle = &result.Fields[i]
		case "DOI":
			doi = &result.Fields[i]
		}
	}
	hasScholarlyEvidence := scholarly[result.SuggestedItemType] &&
		((publicationTitle != nil && publicationTitle.Confidence >= fieldThreshold && publicationTitle.Value != "") ||
			(doi != nil && doi.Confidence >= fieldThreshold && doi.Value != ""))
	effectiveType := item.ItemType
	itemTypeChanged := false
	if result.SuggestedItemType != item.ItemType &&
		(result.ItemTypeConfidence >= typeThreshold || hasScholarlyEvidence) {
		exists, err := s.store.ItemTypeExists(ctx, result.SuggestedItemType)
		if err != nil {
			return nil, err
		}
		if exists {
			effectiveType = result.SuggestedItemType
			itemTypeChanged = true
		}
	}
	allowedFields, err := s.store.AllowedFieldsForType(ctx, effectiveType)
	if err != nil {
		return nil, err
	}
	allowed := map[string]bool{}
	for _, name := range allowedFields {
		allowed[name] = true
	}

	out := &applyResult{
		TypeChanged: itemTypeChanged, AppliedFields: []extractField{},
		SkippedFields: []skippedField{}, SkippedCreators: []extractCreator{},
	}
	mutation := store.ItemMutation{Fields: store.NewOrderedObject()}
	if itemTypeChanged {
		mutation.ItemType = result.SuggestedItemType
	}
	for _, field := range result.Fields {
		skip := func(reason string) {
			out.SkippedFields = append(out.SkippedFields, skippedField{
				Field: field.Field, Value: field.Value, Confidence: field.Confidence, Reason: reason,
			})
		}
		if !allowed[field.Field] {
			skip("字段不允许 " + effectiveType + " 类型")
			continue
		}
		if field.Confidence < fieldThreshold {
			skip(fmt.Sprintf("置信度 %.2f < %s", field.Confidence, formatThreshold(fieldThreshold)))
			continue
		}
		if field.Value == "" {
			skip("值为空")
			continue
		}
		existing, _ := item.Fields.Get(field.Field)
		if existing != "" && !overwrite {
			skip("已有值，未覆盖")
			continue
		}
		mutation.Fields.Set(field.Field, field.Value)
		out.AppliedFields = append(out.AppliedFields, field)
	}

	allConfident := len(result.Creators) > 0
	avg := 0.0
	for _, creator := range result.Creators {
		if creator.Confidence < creatorThreshold {
			allConfident = false
		}
		avg += creator.Confidence
	}
	if len(result.Creators) > 0 {
		avg /= float64(len(result.Creators))
	}
	if len(result.Creators) > 0 && allConfident && avg >= creatorThreshold &&
		(len(item.Creators) == 0 || overwrite) {
		creators := make([]store.CreatorInput, 0, len(result.Creators))
		for _, creator := range result.Creators {
			firstName, lastName := creator.FirstName, creator.LastName
			creators = append(creators, store.CreatorInput{
				FirstName: &firstName, LastName: &lastName, FieldMode: creator.FieldMode,
				CreatorType: creator.CreatorType, OrderIndex: creator.OrderIndex,
			})
		}
		mutation.Creators = creators
		out.AppliedCreators = true
	} else if len(result.Creators) > 0 {
		out.SkippedCreators = result.Creators
	}

	if _, err := s.store.UpdateItem(ctx, item.Key, mutation); err != nil {
		return nil, err
	}
	return out, nil
}

func formatThreshold(value float64) string {
	return strconv.FormatFloat(value, 'f', -1, 64)
}

func (s *Server) postItemExtract(w http.ResponseWriter, r *http.Request) {
	result, err := s.extractItem(r, chiURLParam(r, "key"))
	if err != nil {
		s.writeLLMError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) postItemExtractApply(w http.ResponseWriter, r *http.Request) {
	var body struct {
		FieldThreshold   *float64 `json:"fieldThreshold"`
		CreatorThreshold *float64 `json:"creatorThreshold"`
		TypeThreshold    *float64 `json:"typeThreshold"`
		Overwrite        bool     `json:"overwrite"`
	}
	if r.Body != nil && r.ContentLength != 0 {
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
	}
	fieldThreshold := 0.8
	if body.FieldThreshold != nil {
		fieldThreshold = *body.FieldThreshold
	}
	creatorThreshold := 0.8
	if body.CreatorThreshold != nil {
		creatorThreshold = *body.CreatorThreshold
	}
	typeThreshold := 0.9
	if body.TypeThreshold != nil {
		typeThreshold = *body.TypeThreshold
	}
	result, err := s.extractItem(r, chiURLParam(r, "key"))
	if err != nil {
		s.writeLLMError(w, err)
		return
	}
	applied, err := s.applyExtraction(r.Context(), chiURLParam(r, "key"), result,
		fieldThreshold, creatorThreshold, typeThreshold, body.Overwrite)
	if err != nil {
		s.writeLLMError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Extraction *extractResult `json:"extraction"`
		Applied    *applyResult   `json:"applied"`
	}{result, applied})
}

func (s *Server) postExtractBatch(w http.ResponseWriter, r *http.Request) {
	if s.llmCfg.APIKey == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "未配置 OPENAI_API_KEY"})
		return
	}
	var body struct {
		Threshold     *float64 `json:"threshold"`
		TypeThreshold *float64 `json:"typeThreshold"`
		Limit         float64  `json:"limit"`
		DryRun        bool     `json:"dryRun"`
		Overwrite     bool     `json:"overwrite"`
	}
	if r.Body != nil && r.ContentLength != 0 {
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
	}
	fieldThreshold := 0.8
	if body.Threshold != nil {
		fieldThreshold = *body.Threshold
	}
	typeThreshold := 0.9
	if body.TypeThreshold != nil {
		typeThreshold = *body.TypeThreshold
	}
	all := []store.UnfiledFullTextItem{}
	for page := 1; ; page++ {
		items, total, err := s.store.ListUnfiledWithFulltextDone(r.Context(), page, 200)
		if err != nil {
			s.writeInternal(w, err)
			return
		}
		all = append(all, items...)
		if len(all) >= total || len(items) == 0 {
			break
		}
	}
	targets := all
	if body.Limit > 0 && int(body.Limit) < len(targets) {
		targets = targets[:int(body.Limit)]
	}

	results := []map[string]any{}
	applied, skipped, failed := 0, 0, 0
	for _, target := range targets {
		extraction, err := s.extractItem(r, target.Key)
		if err != nil {
			results = append(results, map[string]any{"key": target.Key, "error": err.Error()})
			failed++
			continue
		}
		if body.DryRun {
			results = append(results, map[string]any{
				"key": target.Key, "extraction": extraction, "applied": nil,
			})
			skipped++
			continue
		}
		apply, err := s.applyExtraction(r.Context(), target.Key, extraction,
			fieldThreshold, fieldThreshold, typeThreshold, body.Overwrite)
		if err != nil {
			results = append(results, map[string]any{"key": target.Key, "error": err.Error()})
			failed++
			continue
		}
		results = append(results, map[string]any{
			"key": target.Key, "extraction": extraction, "applied": apply,
		})
		if len(apply.AppliedFields) > 0 || apply.AppliedCreators || apply.TypeChanged {
			applied++
		} else {
			skipped++
		}
	}
	writeJSON(w, http.StatusOK, struct {
		Processed     int              `json:"processed"`
		Applied       int              `json:"applied"`
		Skipped       int              `json:"skipped"`
		Failed        int              `json:"failed"`
		Threshold     float64          `json:"threshold"`
		TypeThreshold float64          `json:"typeThreshold"`
		DryRun        bool             `json:"dryRun"`
		Results       []map[string]any `json:"results"`
	}{len(results), applied, skipped, failed, fieldThreshold, typeThreshold, body.DryRun, results})
}

func (s *Server) writeLLMError(w http.ResponseWriter, err error) {
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "条目未找到"})
		return
	}
	if strings.Contains(err.Error(), "条目未找到") {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": strings.TrimSpace(err.Error())})
		return
	}
	writeJSON(w, http.StatusBadRequest, map[string]string{"error": strings.TrimSpace(err.Error())})
}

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
			CreatorType: creatorTypeOrAuthor(creator.CreatorType), FieldMode: creator.FieldMode,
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

func (s *Server) postItemCalibrate(w http.ResponseWriter, r *http.Request) {
	if !s.llm.Configured() {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "未配置 OPENAI_API_KEY"})
		return
	}
	key := chiURLParam(r, "key")
	item, err := s.store.GetInternalItemByKey(r.Context(), key)
	if err != nil {
		s.writeLLMError(w, err)
		return
	}
	markdown, err := s.extractMarkdown(r, item.Key)
	if err != nil {
		s.writeLLMError(w, err)
		return
	}
	markdown = truncateRunes(markdown, s.llmCfg.MaxMarkdownChars)
	allowedFields, err := s.store.AllowedFieldsForType(r.Context(), item.ItemType)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	journals := store.CurrentScope(r.Context()).Names()
	userPrompt := buildCalibrationPrompt(item.ItemType, item.Fields, item.Creators, allowedFields, markdown, journals)
	content, err := s.llm.CompleteJSON(r.Context(),
		"你是文献元数据校对助手，只输出 JSON，不输出任何其他内容。", userPrompt)
	if err != nil {
		s.writeLLMError(w, err)
		return
	}
	parsed, err := parseJSONObject(content)
	if err != nil {
		s.writeLLMError(w, err)
		return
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
	writeJSON(w, http.StatusOK, struct {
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
			Model:        s.llmCfg.Model,
			SystemPrompt: "你是文献元数据校对助手，只输出 JSON，不输出任何其他内容。",
			UserPrompt:   userPrompt, RawResponse: content, MarkdownChars: len([]rune(markdown)),
		},
	})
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

func creatorDisplay(creator store.Creator) string {
	if creator.FieldMode == 1 || creator.FirstName == "" {
		return creator.LastName
	}
	if creator.LastName == "" {
		return creator.FirstName
	}
	return creator.LastName + ", " + creator.FirstName
}

func volumeIssuePages(fields *store.OrderedObject) string {
	volume, _ := fields.Get("volume")
	issue, _ := fields.Get("issue")
	pages, _ := fields.Get("pages")
	volume = strings.TrimSpace(volume)
	issue = strings.TrimSpace(issue)
	pages = strings.TrimSpace(pages)
	vi := ""
	if volume != "" {
		vi = volume
	}
	if issue != "" {
		if vi != "" {
			vi += "(" + issue + ")"
		} else {
			vi = "(" + issue + ")"
		}
	}
	if vi != "" && pages != "" {
		return vi + ": " + pages
	}
	if vi != "" {
		return vi
	}
	return pages
}

func (s *Server) buildPaperContext(r *http.Request, key string) (string, error) {
	item, err := s.store.GetInternalItemByKey(r.Context(), key)
	if err != nil {
		return "", fmt.Errorf("条目未找到")
	}
	title, _ := item.Fields.Get("title")
	if title == "" {
		title = "(无标题)"
	}
	pub, _ := item.Fields.Get("publicationTitle")
	if pub == "" {
		pub = "未知"
	}
	date, _ := item.Fields.Get("date")
	year := "未知"
	if match := chatYear.FindString(date); match != "" {
		year = match
	}
	doi, _ := item.Fields.Get("DOI")
	if doi == "" {
		doi = "无"
	}
	authorLabels := make([]string, 0, len(item.Creators))
	for _, creator := range item.Creators {
		if label := creatorDisplay(creator); label != "" {
			authorLabels = append(authorLabels, label)
		}
	}
	authors := "未知"
	if len(authorLabels) > 0 {
		authors = strings.Join(authorLabels, "; ")
	}
	vip := volumeIssuePages(item.Fields)
	if vip == "" {
		vip = "未知"
	}
	metaLines := []string{
		"标题: " + title,
		"作者: " + authors,
		"期刊/来源: " + pub,
		"年份: " + year,
		"卷期页码: " + vip,
		"DOI: " + doi,
	}
	fulltextBlock := "（全文尚未解析，仅有摘要/元数据可用）"
	if res, _, ok := s.loadMarkdown(r, item.Key); ok && res.Markdown != "" {
		markdown := res.Markdown
		if len([]rune(markdown)) > s.chatCfg.MaxMarkdownChars {
			markdown = truncateRunes(markdown, s.chatCfg.MaxMarkdownChars) + "\n\n[...全文过长，已截断...]"
		}
		fulltextBlock = markdown
	} else if abstract, _ := item.Fields.Get("abstractNote"); abstract != "" {
		fulltextBlock = "（全文尚未解析，仅提供摘要）\n" + abstract
	}
	return `你是一个学术论文阅读助手，只根据下面提供的这篇论文的信息回答用户问题。如果论文信息中没有足够依据，请明确说明，不要编造内容。回答使用中文，除非用户用其他语言提问。

## 论文元数据
` + strings.Join(metaLines, "\n") + `

## 论文全文（可能已截断）
<fulltext>
` + fulltextBlock + `
</fulltext>`, nil
}

type uiMessage struct {
	Role    string          `json:"role"`
	Content json.RawMessage `json:"content"`
	Parts   []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	} `json:"parts"`
}

func convertUIMessages(raw []uiMessage) []llm.Message {
	out := make([]llm.Message, 0, len(raw))
	for _, message := range raw {
		role := "user"
		switch message.Role {
		case "assistant":
			role = "assistant"
		case "system":
			role = "system"
		}
		text := ""
		for _, part := range message.Parts {
			if part.Type == "text" {
				text += part.Text
			}
		}
		if text == "" && len(message.Content) > 0 && string(message.Content) != "null" {
			var direct string
			if json.Unmarshal(message.Content, &direct) == nil {
				text = direct
			} else {
				var parts []struct {
					Type string `json:"type"`
					Text string `json:"text"`
				}
				if json.Unmarshal(message.Content, &parts) == nil {
					for _, part := range parts {
						if part.Type == "text" {
							text += part.Text
						}
					}
				}
			}
		}
		if text == "" {
			continue
		}
		out = append(out, llm.Message{Role: role, Content: text})
	}
	return out
}

func (s *Server) postItemChat(w http.ResponseWriter, r *http.Request) {
	item, err := s.store.GetInternalItemByKey(r.Context(), chiURLParam(r, "key"))
	if err != nil {
		s.writeItemError(w, err, "not found")
		return
	}
	info := authFrom(r.Context())
	if !store.InternalItemVisible(r.Context(), item, info != nil && info.CanEdit) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}
	var body struct {
		Messages []uiMessage `json:"messages"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "messages required"})
		return
	}
	if len(body.Messages) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "messages required"})
		return
	}
	system, err := s.buildPaperContext(r, item.Key)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	if s.chatCfg.MaxHistoryMessages > 0 && len(body.Messages) > s.chatCfg.MaxHistoryMessages {
		body.Messages = body.Messages[len(body.Messages)-s.chatCfg.MaxHistoryMessages:]
	}
	messages := convertUIMessages(body.Messages)
	if !s.llm.Configured() {
		s.log.Error("chat stream unavailable", "key", item.Key, "err", "未配置 OPENAI_API_KEY")
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal error"})
		return
	}

	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	flusher, _ := w.(http.Flusher)
	err = s.llm.StreamText(r.Context(), system, messages, 0.3, func(chunk string) error {
		if _, err := io.WriteString(w, chunk); err != nil {
			return err
		}
		if flusher != nil {
			flusher.Flush()
		}
		return nil
	})
	if err != nil && !errors.Is(err, context.Canceled) {
		s.log.Error("chat stream", "key", item.Key, "err", err)
	}
}
