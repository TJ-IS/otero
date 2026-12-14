package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/TJ-IS/otero-go/internal/metadata"
	"github.com/TJ-IS/otero-go/internal/store"
)

var crossrefCompareFields = []string{
	"title", "abstractNote", "publicationTitle", "volume", "issue", "pages",
	"date", "DOI", "ISSN", "url", "language", "publisher",
}

type crossrefDraftCreator struct {
	FirstName   string `json:"firstName"`
	LastName    string `json:"lastName"`
	Name        string `json:"name"`
	CreatorType string `json:"creatorType"`
	FieldMode   int    `json:"fieldMode"`
	OrderIndex  int    `json:"orderIndex"`
}

type crossrefFieldDiff struct {
	Field     string `json:"field"`
	Current   string `json:"current"`
	Suggested string `json:"suggested"`
	Status    string `json:"status"`
}

type crossrefCreatorSummary struct {
	Index       int    `json:"index"`
	Label       string `json:"label"`
	FirstName   string `json:"firstName"`
	LastName    string `json:"lastName"`
	CreatorType string `json:"creatorType"`
	FieldMode   int    `json:"fieldMode"`
}

type crossrefCreators struct {
	Status    string                   `json:"status"`
	Current   []crossrefCreatorSummary `json:"current"`
	Suggested []crossrefCreatorSummary `json:"suggested"`
}

type crossrefSummary struct {
	Match          int    `json:"match"`
	Missing        int    `json:"missing"`
	Conflict       int    `json:"conflict"`
	CreatorsStatus string `json:"creatorsStatus"`
}

type crossrefResult struct {
	DOI               string              `json:"doi"`
	ItemType          string              `json:"itemType"`
	SuggestedItemType string              `json:"suggestedItemType"`
	Fields            []crossrefFieldDiff `json:"fields"`
	Creators          crossrefCreators    `json:"creators"`
	Summary           crossrefSummary     `json:"summary"`
}

func (s *Server) postItemCrossref(w http.ResponseWriter, r *http.Request) {
	var body struct {
		DOI      string                     `json:"doi"`
		Fields   map[string]json.RawMessage `json:"fields"`
		Creators []crossrefDraftCreator     `json:"creators"`
		ItemType string                     `json:"itemType"`
	}
	if r.Body != nil && r.ContentLength != 0 {
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
	}

	key := chiURLParam(r, "key")
	item, err := s.store.GetInternalItemByKey(r.Context(), key)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "item not found"})
			return
		}
		s.writeInternal(w, err)
		return
	}

	doi := strings.TrimSpace(body.DOI)
	if doi == "" {
		doi, _ = item.Fields.Get("DOI")
		doi = strings.TrimSpace(doi)
	}
	if doi == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "条目没有 DOI，无法查询 CrossRef"})
		return
	}

	message, err := metadata.FetchCrossref(r.Context(), doi)
	if err != nil {
		s.log.Warn("crossref lookup failed", "doi", doi, "err", err)
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "CrossRef 未找到 DOI: " + doi})
		return
	}
	mapped := metadata.MapCrossref(message)
	if abstract := mapped.Fields["abstractNote"]; abstract != "" {
		mapped.Fields["abstractNote"] = metadata.NormalizeCompareValue(abstract)
	}

	currentType := item.ItemType
	if body.ItemType != "" {
		currentType = body.ItemType
	}

	fields := []crossrefFieldDiff{}
	for _, name := range crossrefCompareFields {
		suggested := mapped.Fields[name]
		if suggested == "" {
			continue
		}
		current := ""
		if body.Fields != nil {
			if raw, ok := body.Fields[name]; ok {
				current = jsString(raw)
			}
		} else {
			current, _ = item.Fields.Get(name)
		}
		curNorm := strings.ToLower(metadata.NormalizeCompareValue(current))
		sugNorm := strings.ToLower(metadata.NormalizeCompareValue(suggested))
		status := "conflict"
		if curNorm == "" {
			status = "missing"
		} else if curNorm == sugNorm {
			status = "match"
		}
		fields = append(fields, crossrefFieldDiff{
			Field: name, Current: current, Suggested: suggested, Status: status,
		})
	}

	currentCreators := make([]crossrefDraftCreator, 0, len(item.Creators))
	if body.Creators != nil {
		currentCreators = body.Creators
	} else {
		for _, creator := range item.Creators {
			currentCreators = append(currentCreators, crossrefDraftCreator{
				FirstName: creator.FirstName, LastName: creator.LastName,
				CreatorType: creator.CreatorType, FieldMode: creator.FieldMode,
				OrderIndex: creator.OrderIndex,
			})
		}
	}
	suggestedCreators := make([]crossrefDraftCreator, 0, len(mapped.Creators))
	for i, creator := range mapped.Creators {
		lastName := creator.LastName
		if lastName == "" {
			lastName = creator.Name
		}
		fieldMode := creator.FieldMode
		if creator.Name != "" && creator.FirstName == "" {
			fieldMode = 1
		}
		creatorType := creator.CreatorType
		if creatorType == "" {
			creatorType = "author"
		}
		suggestedCreators = append(suggestedCreators, crossrefDraftCreator{
			FirstName: creator.FirstName, LastName: lastName, Name: creator.Name,
			CreatorType: creatorType, FieldMode: fieldMode, OrderIndex: i,
		})
	}

	curKeys := make([]string, 0, len(currentCreators))
	for _, creator := range currentCreators {
		if value := creatorKey(creator); value != "" {
			curKeys = append(curKeys, value)
		}
	}
	sugKeys := make([]string, 0, len(suggestedCreators))
	for _, creator := range suggestedCreators {
		if value := creatorKey(creator); value != "" {
			sugKeys = append(sugKeys, value)
		}
	}
	creatorsStatus := "match"
	switch {
	case len(sugKeys) == 0:
	case len(curKeys) == 0:
		creatorsStatus = "missing"
	case len(curKeys) != len(sugKeys):
		creatorsStatus = "conflict"
	default:
		for i := range curKeys {
			if curKeys[i] != sugKeys[i] {
				creatorsStatus = "conflict"
				break
			}
		}
	}

	outCurrent := make([]crossrefCreatorSummary, 0, len(currentCreators))
	for i, creator := range currentCreators {
		outCurrent = append(outCurrent, crossrefCreatorSummary{
			Index: i, Label: creatorLabel(creator), FirstName: creator.FirstName,
			LastName: creator.LastName, CreatorType: creatorTypeOrAuthor(creator.CreatorType),
			FieldMode: creator.FieldMode,
		})
	}
	outSuggested := make([]crossrefCreatorSummary, 0, len(suggestedCreators))
	for i, creator := range suggestedCreators {
		outSuggested = append(outSuggested, crossrefCreatorSummary{
			Index: i, Label: creatorLabel(creator), FirstName: creator.FirstName,
			LastName: creator.LastName, CreatorType: creatorTypeOrAuthor(creator.CreatorType),
			FieldMode: creator.FieldMode,
		})
	}

	summary := crossrefSummary{CreatorsStatus: creatorsStatus}
	for _, field := range fields {
		switch field.Status {
		case "match":
			summary.Match++
		case "missing":
			summary.Missing++
		case "conflict":
			summary.Conflict++
		}
	}

	writeJSON(w, http.StatusOK, crossrefResult{
		DOI: doi, ItemType: currentType, SuggestedItemType: mapped.ItemType,
		Fields: fields,
		Creators: crossrefCreators{
			Status: creatorsStatus, Current: outCurrent, Suggested: outSuggested,
		},
		Summary: summary,
	})
}

// jsString approximates String(value ?? ”) for the JSON values accepted by
// the draft-fields override.
func jsString(raw json.RawMessage) string {
	if len(raw) == 0 || string(raw) == "null" {
		return ""
	}
	var value any
	if err := json.Unmarshal(raw, &value); err != nil {
		return ""
	}
	switch typed := value.(type) {
	case string:
		return typed
	case bool:
		if typed {
			return "true"
		}
		return "false"
	case float64:
		return strings.TrimRight(strings.TrimRight(fmt.Sprintf("%f", typed), "0"), ".")
	default:
		return fmt.Sprint(typed)
	}
}

func creatorKey(creator crossrefDraftCreator) string {
	if creator.FieldMode == 1 || (creator.Name != "" && creator.FirstName == "" && creator.LastName == "") {
		name := creator.Name
		if name == "" {
			name = creator.LastName
		}
		return strings.ToLower(metadata.NormalizeCompareValue(name))
	}
	return strings.ToLower(metadata.NormalizeCompareValue(
		creator.LastName + "|" + creator.FirstName,
	))
}

func creatorLabel(creator crossrefDraftCreator) string {
	if creator.FieldMode == 1 || (creator.Name != "" && creator.FirstName == "") {
		if creator.Name != "" {
			return creator.Name
		}
		return creator.LastName
	}
	if creator.LastName != "" && creator.FirstName != "" {
		return creator.LastName + ", " + creator.FirstName
	}
	if creator.LastName != "" {
		return creator.LastName
	}
	return creator.FirstName
}

func creatorTypeOrAuthor(value string) string {
	if value == "" {
		return "author"
	}
	return value
}
