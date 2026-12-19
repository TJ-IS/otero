package httpapi

import (
	"slices"

	"github.com/TJ-IS/otero-go/internal/store"
)

type compactCreator struct {
	ID          int    `json:"id"`
	FirstName   string `json:"firstName"`
	LastName    string `json:"lastName"`
	CreatorType string `json:"creatorType"`
}

type excerpt struct {
	Field string `json:"field"`
	Text  string `json:"text"`
}

type compactArticle struct {
	Key           string               `json:"key"`
	ItemType      string               `json:"itemType"`
	Fields        *store.OrderedObject `json:"fields"`
	Creators      []compactCreator     `json:"creators"`
	MatchedFields []string             `json:"matchedFields,omitempty"`
	Snippet       *excerpt             `json:"snippet,omitempty"`
	Resources     *store.ItemResources `json:"resources,omitempty"`
}

type compactPage struct {
	Items      []compactArticle `json:"items"`
	Total      int              `json:"total"`
	Page       int              `json:"page"`
	PageSize   int              `json:"pageSize"`
	TotalPages int              `json:"totalPages"`
}

func summarizePage(page *store.ArticlePage) compactPage {
	result := compactPage{make([]compactArticle, 0, len(page.Items)), page.Total, page.Page, page.PageSize, page.TotalPages}
	for _, item := range page.Items {
		row := compactArticle{
			Key: item.Key, ItemType: item.ItemType, Fields: store.NewOrderedObject(),
			Creators:      make([]compactCreator, 0, len(item.Creators)),
			MatchedFields: item.MatchedFields, Resources: item.Resources,
		}
		for _, field := range []string{"title", "publicationTitle", "date", "DOI"} {
			if value, ok := item.Fields.Get(field); ok {
				row.Fields.Set(field, value)
			}
		}
		for _, person := range item.Creators {
			row.Creators = append(row.Creators, compactCreator{person.ID, person.FirstName, person.LastName, person.CreatorType})
		}
		if item.Preview != "" {
			field := "fullText"
			if slices.Contains(row.MatchedFields, "abstractNote") {
				field = "abstractNote"
			}
			row.Snippet = &excerpt{field, item.Preview}
		}
		result.Items = append(result.Items, row)
	}
	return result
}

func presentArticles(page *store.ArticlePage, compact bool) any {
	if compact {
		return summarizePage(page)
	}
	return page
}
