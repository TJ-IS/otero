package ingest

import (
	"github.com/TJ-IS/otero-go/internal/metadata"
	"github.com/TJ-IS/otero-go/internal/store"
)

var mappedFieldOrder = map[string][]string{
	"crossref": {
		"title", "publicationTitle", "volume", "issue", "pages", "date",
		"DOI", "ISSN", "url", "language", "publisher", "abstractNote",
	},
	"arxiv": {
		"title", "abstractNote", "date", "DOI", "url", "repository", "extra",
	},
	"openlibrary": {
		"title", "publisher", "place", "date", "numPages", "url",
		"abstractNote", "ISBN",
	},
	"fallback": {"title", "date", "DOI", "abstractNote"},
}

func orderMappedFields(source string, values map[string]string) *store.OrderedObject {
	fields := store.NewOrderedObject()
	for _, name := range mappedFieldOrder[source] {
		if value := values[name]; value != "" {
			fields.Set(name, value)
		}
	}
	return fields
}

func Mutation(sourceName string, mapped metadata.Mapped) store.ItemMutation {
	fields := orderMappedFields(sourceName, mapped.Fields)
	creators := make([]store.CreatorInput, 0, len(mapped.Creators))
	for _, creator := range mapped.Creators {
		if creator.Name != "" && creator.FirstName == "" {
			name := creator.Name
			creators = append(creators, store.CreatorInput{
				LastName: &name, FieldMode: 1, CreatorType: metadata.CreatorTypeOrAuthor(creator.CreatorType),
			})
			continue
		}
		firstName, lastName := creator.FirstName, creator.LastName
		fieldMode := creator.FieldMode
		creators = append(creators, store.CreatorInput{
			FirstName: &firstName, LastName: &lastName, FieldMode: fieldMode,
			CreatorType: metadata.CreatorTypeOrAuthor(creator.CreatorType),
		})
	}
	return store.ItemMutation{ItemType: mapped.ItemType, Fields: fields, Creators: creators}
}
