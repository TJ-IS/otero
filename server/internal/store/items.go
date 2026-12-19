package store

// Creator is one entry of an item's creators array.
type Creator struct {
	ID          int    `json:"id"`
	FirstName   string `json:"firstName"`
	LastName    string `json:"lastName"`
	FieldMode   int    `json:"fieldMode"`
	CreatorType string `json:"creatorType"`
	OrderIndex  int    `json:"orderIndex"`
}

// ItemJSON is the wire shape produced by Item.toJSON().
//
// Field order matters: the contract test compares bodies byte-for-byte.
type ItemJSON struct {
	JournalID    int            `json:"-"`
	ID           int            `json:"id"`
	Key          string         `json:"key"`
	DateAdded    string         `json:"dateAdded"`
	DateModified string         `json:"dateModified"`
	Version      int            `json:"version"`
	Deleted      bool           `json:"deleted"`
	ItemType     string         `json:"itemType"`
	ParentItemID *int           `json:"parentItemID"`
	Fields       *OrderedObject `json:"fields"`
	Creators     []Creator      `json:"creators"`
	Resources    *ItemResources `json:"resources,omitempty"`
	*SearchMatch
	MatchedFields []string `json:"-"`
	Preview       string   `json:"-"`
}

// SearchMatch is included only when a full-text hit or snippet exists.
type SearchMatch struct {
	FulltextHit     bool    `json:"fulltextHit"`
	FulltextSnippet *string `json:"fulltextSnippet"`
}

// ArticlePage is the /articles payload.
type ArticlePage struct {
	Items      []ItemJSON `json:"items"`
	Total      int        `json:"total"`
	Page       int        `json:"page"`
	PageSize   int        `json:"pageSize"`
	TotalPages int        `json:"totalPages"`
}

// Field and creator aggregation shared by article lists and DOI lookup.
const hydrateFields = `
       JOIN "itemTypes" it ON it."itemTypeID" = i."itemTypeID"
       LEFT JOIN LATERAL (
         SELECT json_object_agg(f."fieldName", v.value ORDER BY d."fieldID") AS fields
         FROM "itemData" d
         JOIN fields f ON f."fieldID" = d."fieldID"
         JOIN "itemDataValues" v ON v."valueID" = d."valueID"
         WHERE d."itemID" = i."itemID"`

const hydrateCreators = `
       LEFT JOIN LATERAL (
         SELECT json_agg(json_build_object(
           'id', c."creatorID", 'firstName', c."firstName", 'lastName', c."lastName",
           'fieldMode', c."fieldMode", 'creatorType', ct."creatorType", 'orderIndex', ic."orderIndex"
         ) ORDER BY ic."orderIndex") AS creators
         FROM "itemCreators" ic
         JOIN creators c ON c."creatorID" = ic."creatorID"
         JOIN "creatorTypes" ct ON ct."creatorTypeID" = ic."creatorTypeID"
         WHERE ic."itemID" = i."itemID"
       ) creators_agg ON true`

const hydrateJoins = hydrateFields + `
       ) fields_agg ON true` + hydrateCreators

// Library rows never display abstracts or full-text excerpts. Apply the
// projection after ranking and pagination, keeping the search index intact.
const libraryJoins = hydrateFields + `
           AND f."fieldName" IN ('title', 'date', 'publicationTitle', 'proceedingsTitle')
       ) fields_agg ON true` + hydrateCreators

// ListItemsOptions mirrors the options Items.list() receives from the open API.
type ListItemsOptions struct {
	Filters Filters
	Search  string // trimmed free-text search, empty when absent

	RequireDOIForArticles bool
	// IncludeDeleted and TopLevelOnly are internal-API knobs. The open API
	// always leaves IncludeDeleted false and sets TopLevelOnly true.
	IncludeDeleted bool
	TopLevelOnly   bool
	LibraryRows    bool
	exportBatch    func([]ItemJSON)
	CreatorID      *int
	Collection     string
	// SortField/SortDir default to dateModified/desc on the internal API; the
	// open API always asks for date/desc.
	SortField string
	SortDir   string
}
