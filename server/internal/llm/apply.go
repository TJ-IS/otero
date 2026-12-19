package llm

import (
	"context"
	"fmt"
	"strconv"

	"github.com/TJ-IS/otero-go/internal/store"
)

func (s Service) Apply(
	ctx context.Context, key string, result *Extraction, fieldThreshold, creatorThreshold, typeThreshold float64, overwrite bool,
) (*Applied, error) {
	item, err := s.DB.GetInternalItemByKey(ctx, key)
	if err != nil {
		return nil, err
	}
	scholarly := map[string]bool{
		"journalArticle": true, "preprint": true, "book": true, "bookSection": true,
		"conferencePaper": true, "thesis": true, "report": true,
	}
	var publicationTitle, doi *Field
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
		exists, err := s.DB.ItemTypeExists(ctx, result.SuggestedItemType)
		if err != nil {
			return nil, err
		}
		if exists {
			effectiveType = result.SuggestedItemType
			itemTypeChanged = true
		}
	}
	allowedFields, err := s.DB.AllowedFieldsForType(ctx, effectiveType)
	if err != nil {
		return nil, err
	}
	allowed := map[string]bool{}
	for _, name := range allowedFields {
		allowed[name] = true
	}

	out := &Applied{
		TypeChanged: itemTypeChanged, AppliedFields: []Field{},
		SkippedFields: []skippedField{}, SkippedCreators: []Creator{},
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

	if _, err := s.DB.UpdateItem(ctx, item.Key, mutation); err != nil {
		return nil, err
	}
	return out, nil
}

func formatThreshold(value float64) string {
	return strconv.FormatFloat(value, 'f', -1, 64)
}
