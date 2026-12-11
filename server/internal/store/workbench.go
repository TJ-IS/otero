package store

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
)

// schemaCatalog holds the dictionary tables Item.save() consults. The Node
// implementation keeps these in process-wide maps; loading them per write is
// cheap and avoids stale state after a test database is recreated.
type schemaCatalog struct {
	itemTypes     map[string]int
	itemTypeNames map[int]string
	fields        map[string]int
	creatorTypes  map[string]int
	allowed       map[int]map[int]bool
}

func (s *Store) loadSchemaCatalog(ctx context.Context) (*schemaCatalog, error) {
	c := &schemaCatalog{
		itemTypes:     map[string]int{},
		itemTypeNames: map[int]string{},
		fields:        map[string]int{},
		creatorTypes:  map[string]int{},
		allowed:       map[int]map[int]bool{},
	}

	rows, err := s.pool.Query(ctx, `SELECT "itemTypeID", "typeName" FROM "itemTypes"`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var id int
		var name string
		if err := rows.Scan(&id, &name); err != nil {
			rows.Close()
			return nil, err
		}
		c.itemTypes[name] = id
		c.itemTypeNames[id] = name
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	rows, err = s.pool.Query(ctx, `SELECT "fieldID", "fieldName" FROM fields`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var id int
		var name string
		if err := rows.Scan(&id, &name); err != nil {
			rows.Close()
			return nil, err
		}
		c.fields[name] = id
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	rows, err = s.pool.Query(ctx, `SELECT "creatorTypeID", "creatorType" FROM "creatorTypes"`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var id int
		var name string
		if err := rows.Scan(&id, &name); err != nil {
			rows.Close()
			return nil, err
		}
		c.creatorTypes[name] = id
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	rows, err = s.pool.Query(ctx, `SELECT "itemTypeID", "fieldID" FROM "itemTypeFields"`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var typeID, fieldID int
		if err := rows.Scan(&typeID, &fieldID); err != nil {
			rows.Close()
			return nil, err
		}
		if c.allowed[typeID] == nil {
			c.allowed[typeID] = map[int]bool{}
		}
		c.allowed[typeID][fieldID] = true
	}
	rows.Close()
	return c, rows.Err()
}

// CreatorInput is the mutable creator shape accepted by POST/PATCH /items.
type CreatorInput struct {
	FirstName   *string `json:"firstName"`
	LastName    *string `json:"lastName"`
	FieldMode   int     `json:"fieldMode"`
	CreatorType string  `json:"creatorType"`
	OrderIndex  int     `json:"orderIndex"`
}

// ItemMutation is the body shared by create and update.
type ItemMutation struct {
	ItemType string
	Fields   *OrderedObject
	Creators []CreatorInput
}

// AttachmentJSON is Attachment.toJSON().
type AttachmentJSON struct {
	ItemJSON
	LinkMode    int     `json:"linkMode"`
	ContentType *string `json:"contentType"`
	Path        *string `json:"path"`
	MD5         *string `json:"md5"`
	MTime       *int64  `json:"mtime"`
}

// CollectionJSON is Collection.toJSON().
type CollectionJSON struct {
	ID                 int    `json:"id"`
	Key                string `json:"key"`
	DateAdded          string `json:"dateAdded"`
	DateModified       string `json:"dateModified"`
	Version            int    `json:"version"`
	Deleted            bool   `json:"deleted"`
	Name               string `json:"name"`
	ParentCollectionID *int   `json:"parentCollectionID"`
}

// CollectionItem is the lightweight item reference returned by
// GET /api/collections/:key.
type CollectionItem struct {
	Key      string `json:"key"`
	ItemType int    `json:"itemType"`
}

// GenerateKey mirrors generateKey(): eight characters from the Zotero
// unambiguous base32 alphabet.
func GenerateKey() (string, error) {
	const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
	buf := make([]byte, 8)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	out := make([]byte, len(buf))
	for i, b := range buf {
		out[i] = alphabet[int(b)%len(alphabet)]
	}
	return string(out), nil
}

func validCreatorType(c *schemaCatalog, name string) int {
	if id := c.creatorTypes[name]; id != 0 {
		return id
	}
	return c.creatorTypes["author"]
}

func (s *Store) getOrCreateValueID(ctx context.Context, tx pgx.Tx, value string) (int, error) {
	var id int
	err := tx.QueryRow(ctx,
		`SELECT "valueID" FROM "itemDataValues" WHERE md5(value) = md5($1)`, value).Scan(&id)
	if err == nil {
		return id, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return 0, err
	}
	err = tx.QueryRow(ctx, `
      INSERT INTO "itemDataValues"(value) VALUES ($1)
      ON CONFLICT ((md5(value))) DO UPDATE SET value = "itemDataValues".value
      RETURNING "valueID"`, value).Scan(&id)
	return id, err
}

func (s *Store) setItemField(ctx context.Context, tx pgx.Tx, itemID, fieldID int, value string) error {
	valueID, err := s.getOrCreateValueID(ctx, tx, value)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `
      INSERT INTO "itemData"("itemID", "fieldID", "valueID") VALUES ($1, $2, $3)
      ON CONFLICT ("itemID", "fieldID") DO UPDATE SET "valueID" = EXCLUDED."valueID"`,
		itemID, fieldID, valueID)
	return err
}

func (s *Store) setItemCreators(ctx context.Context, tx pgx.Tx, catalog *schemaCatalog, itemID int, creators []CreatorInput) error {
	if _, err := tx.Exec(ctx, `DELETE FROM "itemCreators" WHERE "itemID"=$1`, itemID); err != nil {
		return err
	}
	seen := map[string]bool{}
	for i, c := range creators {
		var creatorID int
		err := tx.QueryRow(ctx, `SELECT "creatorID" FROM creators
          WHERE "firstName" IS NOT DISTINCT FROM $1
            AND "lastName" IS NOT DISTINCT FROM $2
            AND "fieldMode"=$3`, c.FirstName, c.LastName, c.FieldMode).Scan(&creatorID)
		if errors.Is(err, pgx.ErrNoRows) {
			err = tx.QueryRow(ctx,
				`INSERT INTO creators("firstName", "lastName", "fieldMode") VALUES ($1, $2, $3)
                 RETURNING "creatorID"`,
				c.FirstName, c.LastName, c.FieldMode).Scan(&creatorID)
		}
		if err != nil {
			return err
		}
		typeID := validCreatorType(catalog, c.CreatorType)
		key := fmt.Sprintf("%d:%d", creatorID, typeID)
		if seen[key] {
			continue
		}
		seen[key] = true
		order := c.OrderIndex
		if order == 0 {
			order = i
		}
		if _, err := tx.Exec(ctx, `
          INSERT INTO "itemCreators"("itemID", "creatorID", "creatorTypeID", "orderIndex")
          VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
			itemID, creatorID, typeID, order); err != nil {
			return err
		}
	}
	return nil
}

// CreateItem ports new Item().setItemType().setField().setCreators().save().
func (s *Store) CreateItem(ctx context.Context, in ItemMutation) (*ItemJSON, error) {
	catalog, err := s.loadSchemaCatalog(ctx)
	if err != nil {
		return nil, err
	}
	typeID := catalog.itemTypes[in.ItemType]
	if typeID == 0 {
		return nil, fmt.Errorf("unknown itemType: %s", in.ItemType)
	}
	key, err := GenerateKey()
	if err != nil {
		return nil, err
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	now := nowUTC()
	var itemID int
	if err := tx.QueryRow(ctx, `
      INSERT INTO items("itemTypeID", key, "dateAdded", "dateModified")
      VALUES ($1, $2, $3, $4) RETURNING "itemID"`,
		typeID, key, now, now).Scan(&itemID); err != nil {
		return nil, err
	}

	if in.Fields != nil {
		for _, name := range in.Fields.Keys() {
			fieldID := catalog.fields[name]
			if fieldID == 0 {
				return nil, fmt.Errorf("unknown field: %s", name)
			}
			if !catalog.allowed[typeID][fieldID] {
				continue
			}
			value, _ := in.Fields.Get(name)
			if err := s.setItemField(ctx, tx, itemID, fieldID, value); err != nil {
				return nil, err
			}
		}
	}

	if len(in.Creators) > 0 {
		if err := s.setItemCreators(ctx, tx, catalog, itemID, in.Creators); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return s.GetInternalItemByKey(ctx, key)
}

// UpdateItem ports Item.loadByKey().apply changes.save().
func (s *Store) UpdateItem(ctx context.Context, key string, in ItemMutation) (*ItemJSON, error) {
	catalog, err := s.loadSchemaCatalog(ctx)
	if err != nil {
		return nil, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var itemID, typeID int
	if err := tx.QueryRow(ctx, `SELECT "itemID", "itemTypeID" FROM items WHERE key=$1`, key).Scan(&itemID, &typeID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	originalType := typeID
	if in.ItemType != "" {
		typeID = catalog.itemTypes[in.ItemType]
		if typeID == 0 {
			return nil, fmt.Errorf("unknown itemType: %s", in.ItemType)
		}
	}

	if _, err := tx.Exec(ctx,
		`UPDATE items SET "itemTypeID"=$1, "dateModified"=$2 WHERE "itemID"=$3`,
		typeID, nowUTC(), itemID); err != nil {
		return nil, err
	}

	if in.Fields != nil {
		effectiveType := typeID
		allowed := catalog.allowed[effectiveType]
		for _, name := range in.Fields.Keys() {
			fieldID := catalog.fields[name]
			if fieldID == 0 || !allowed[fieldID] {
				continue
			}
			value, _ := in.Fields.Get(name)
			if value == "" {
				if _, err := tx.Exec(ctx,
					`DELETE FROM "itemData" WHERE "itemID"=$1 AND "fieldID"=$2`,
					itemID, fieldID); err != nil {
					return nil, err
				}
			} else if err := s.setItemField(ctx, tx, itemID, fieldID, value); err != nil {
				return nil, err
			}
		}
	}
	_ = originalType

	if in.Creators != nil {
		if err := s.setItemCreators(ctx, tx, catalog, itemID, in.Creators); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return s.GetInternalItemByKey(ctx, key)
}

// DeleteItem soft-deletes or permanently removes an item and its children.
func (s *Store) DeleteItem(ctx context.Context, key string, permanent bool) error {
	var itemID int
	if err := s.pool.QueryRow(ctx, `SELECT "itemID" FROM items WHERE key=$1`, key).Scan(&itemID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	if !permanent {
		_, err := s.pool.Exec(ctx,
			`UPDATE items SET deleted=1, "dateModified"=$1 WHERE "itemID"=$2`, nowUTC(), itemID)
		return err
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `DELETE FROM items WHERE "parentItemID"=$1`, itemID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM items WHERE "itemID"=$1`, itemID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// GetInternalItemByKey loads an item regardless of visibility. The handler is
// responsible for hideFromPublic.
func (s *Store) GetInternalItemByKey(ctx context.Context, key string) (*ItemJSON, error) {
	rows, err := s.pool.Query(ctx, itemSelect+` WHERE i.key = $1`, key)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		if err := rows.Err(); err != nil {
			return nil, err
		}
		return nil, ErrNotFound
	}
	item, _, err := scanItemRow(rows)
	if err != nil {
		return nil, err
	}
	return &item, nil
}

// InternalItemVisible applies hideFromPublic().
func InternalItemVisible(item *ItemJSON, isEditor bool) bool {
	if item == nil {
		return false
	}
	if isEditor {
		return true
	}
	if item.Deleted || item.ParentItemID != nil {
		return false
	}
	title, _ := item.Fields.Get("publicationTitle")
	if _, ok := whitelistSet[title]; !ok {
		return false
	}
	if item.ItemType == "journalArticle" {
		doi, _ := item.Fields.Get("DOI")
		return strings.TrimSpace(doi) != ""
	}
	return true
}

// ListInternalItemKeys returns every matching key, oldest dateAdded first.
func (s *Store) ListInternalItemKeys(ctx context.Context, opts ListItemsOptions) ([]string, error) {
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}
	p := &queryParams{}
	where := []string{`i."parentItemID" IS NULL`}
	joins := []string{}
	if !opts.IncludeDeleted {
		where = append(where, "i.deleted = 0")
	}
	f := opts.Filters
	if f.Type != "" {
		var typeID int
		if err := s.pool.QueryRow(ctx, `SELECT "itemTypeID" FROM "itemTypes" WHERE "typeName"=$1`, f.Type).Scan(&typeID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return []string{}, nil
			}
			return nil, err
		}
		where = append(where, fmt.Sprintf(`i."itemTypeID" = %s`, p.add(typeID)))
	}

	journalList := []string{}
	if f.Journal != "" && f.Journal != UnfiledName {
		journalList = []string{f.Journal}
	} else if f.Journal == "" && len(f.Journals) > 0 {
		journalList = f.Journals
	} else if f.Journal == "" && opts.BasketOnly {
		journalList = BasketJournals
	}
	if f.Journal == UnfiledName && ids.PublicationTitle != 0 {
		jp := p.add(ids.PublicationTitle)
		ph := make([]string, len(BasketJournals))
		for i, j := range BasketJournals {
			ph[i] = p.add(j)
		}
		where = append(where, fmt.Sprintf(`NOT EXISTS (
          SELECT 1 FROM "itemData" d JOIN "itemDataValues" v ON v."valueID"=d."valueID"
          WHERE d."itemID"=i."itemID" AND d."fieldID"=%s AND v.value IN (%s)
        )`, jp, strings.Join(ph, ",")))
	} else if len(journalList) > 0 && ids.PublicationTitle != 0 {
		jp := p.add(ids.PublicationTitle)
		vp := p.add(journalList)
		joins = append(joins,
			fmt.Sprintf(`JOIN "itemData" scope_jd ON scope_jd."itemID"=i."itemID" AND scope_jd."fieldID"=%s`, jp),
			fmt.Sprintf(`JOIN "itemDataValues" scope_jv ON scope_jv."valueID"=scope_jd."valueID" AND scope_jv.value=ANY(%s::text[])`, vp))
	}
	if (f.YearFrom != nil || f.YearTo != nil) && ids.Date != 0 {
		dp := p.add(ids.Date)
		conds := []string{}
		if f.YearFrom != nil {
			conds = append(conds, fmt.Sprintf(`SUBSTRING(scope_yv.value FROM '(1[5-9][0-9]{2}|20[0-9]{2})')::int >= %s`, p.add(*f.YearFrom)))
		}
		if f.YearTo != nil {
			conds = append(conds, fmt.Sprintf(`SUBSTRING(scope_yv.value FROM '(1[5-9][0-9]{2}|20[0-9]{2})')::int <= %s`, p.add(*f.YearTo)))
		}
		joins = append(joins,
			fmt.Sprintf(`JOIN "itemData" scope_yd ON scope_yd."itemID"=i."itemID" AND scope_yd."fieldID"=%s`, dp),
			fmt.Sprintf(`JOIN "itemDataValues" scope_yv ON scope_yv."valueID"=scope_yd."valueID" AND %s`, strings.Join(conds, " AND ")))
	}
	if f.Journal != "" && f.Journal != UnfiledName && ids.PublicationTitle != 0 {
		// handled by journalList
	}
	if opts.RequireDOIForArticles && ids.JournalArticle != 0 && ids.DOI != 0 {
		tp, dp := p.add(ids.JournalArticle), p.add(ids.DOI)
		joins = append(joins,
			fmt.Sprintf(`LEFT JOIN "itemData" scope_doi ON scope_doi."itemID"=i."itemID" AND scope_doi."fieldID"=%s`, dp),
			`LEFT JOIN "itemDataValues" scope_doiv ON scope_doiv."valueID"=scope_doi."valueID"`)
		where = append(where, fmt.Sprintf(`(i."itemTypeID" <> %s OR (scope_doiv.value IS NOT NULL AND BTRIM(scope_doiv.value) <> ''))`, tp))
	}
	if opts.Collection != "" {
		where = append(where, fmt.Sprintf(`EXISTS (
          SELECT 1 FROM "collectionItems" ci
          JOIN collections c ON c."collectionID"=ci."collectionID"
          WHERE ci."itemID"=i."itemID" AND c.key=%s
        )`, p.add(opts.Collection)))
	}
	if len(opts.Filters.Journals) == 0 && f.Journal == UnfiledName && !opts.BasketOnly {
		// explicit unfiled is already handled
	}

	search := strings.TrimSpace(opts.Search)
	cte := ""
	if search != "" {
		var join string
		cte, join = rankSearchHitsCte(search, ids, p)
		joins = append(joins, join)
	}
	prefix := ""
	if cte != "" {
		prefix = "WITH " + cte
	}
	sql := fmt.Sprintf(`%s SELECT i.key FROM items i %s WHERE TRUE %s ORDER BY i."dateAdded" DESC`,
		prefix, strings.Join(joins, "\n"), conjunction(where))
	rows, err := s.pool.Query(ctx, sql, p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	keys := make([]string, 0, 256)
	for rows.Next() {
		var key string
		if err := rows.Scan(&key); err != nil {
			return nil, err
		}
		keys = append(keys, key)
	}
	return keys, rows.Err()
}

// ListAttachmentsByParent mirrors Attachment.listByParent().
func (s *Store) ListAttachmentsByParent(ctx context.Context, parentID int) ([]AttachmentJSON, error) {
	const q = `
    SELECT i.*, it."typeName" AS "itemTypeName",
      COALESCE(fields_agg.fields, '{}'::json) AS fields,
      COALESCE(creators_agg.creators, '[]'::json) AS creators,
      0::int AS _total,
      a."linkMode", a."contentType", a.path, a.md5, a.mtime
    FROM "itemAttachments" a
    JOIN items i ON i."itemID" = a."itemID"
    JOIN "itemTypes" it ON it."itemTypeID" = i."itemTypeID"
    LEFT JOIN LATERAL (
      SELECT json_object_agg(f."fieldName", v.value) AS fields
      FROM "itemData" d JOIN fields f ON f."fieldID"=d."fieldID"
      JOIN "itemDataValues" v ON v."valueID"=d."valueID"
      WHERE d."itemID"=i."itemID"
    ) fields_agg ON true
    LEFT JOIN LATERAL (
      SELECT json_agg(json_build_object(
        'id', c."creatorID", 'firstName', c."firstName", 'lastName', c."lastName",
        'fieldMode', c."fieldMode", 'creatorType', ct."creatorType", 'orderIndex', ic."orderIndex"
      ) ORDER BY ic."orderIndex") AS creators
      FROM "itemCreators" ic JOIN creators c ON c."creatorID"=ic."creatorID"
      JOIN "creatorTypes" ct ON ct."creatorTypeID"=ic."creatorTypeID"
      WHERE ic."itemID"=i."itemID"
    ) creators_agg ON true
    WHERE a."parentItemID"=$1`
	rows, err := s.pool.Query(ctx, q, parentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []AttachmentJSON
	for rows.Next() {
		it, _, err := scanItemRow(rows)
		if err != nil {
			return nil, err
		}
		raw := rows.RawValues()
		byName := map[string][]byte{}
		for i, fd := range rows.FieldDescriptions() {
			byName[string(fd.Name)] = raw[i]
		}
		a := AttachmentJSON{ItemJSON: it}
		if b := byName["linkMode"]; b != nil {
			a.LinkMode = int(int32(uint32(b[0])<<24 | uint32(b[1])<<16 | uint32(b[2])<<8 | uint32(b[3])))
		}
		for name, dst := range map[string]**string{"contentType": &a.ContentType, "path": &a.Path, "md5": &a.MD5} {
			if b := byName[name]; b != nil {
				v := string(b)
				*dst = &v
			}
		}
		if b := byName["mtime"]; b != nil && len(b) == 8 {
			var v int64
			for _, x := range b {
				v = v<<8 | int64(x)
			}
			a.MTime = &v
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

// AttachmentBelongsToParentPDF checks the optional attachment query parameter.
func (s *Store) AttachmentBelongsToParentPDF(ctx context.Context, parentID int, key string) (bool, error) {
	var contentType, path *string
	err := s.pool.QueryRow(ctx, `
      SELECT a."contentType", a.path
      FROM "itemAttachments" a JOIN items i ON i."itemID"=a."itemID"
      WHERE a."parentItemID"=$1 AND i.key=$2`, parentID, key).Scan(&contentType, &path)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	ct := strings.ToLower(*contentType)
	p := strings.ToLower(*path)
	return strings.Contains(ct, "pdf") || strings.HasSuffix(p, ".pdf"), nil
}

// GetCollectionByKey returns a live or deleted collection.
func (s *Store) GetCollectionByKey(ctx context.Context, key string) (*CollectionJSON, error) {
	var c CollectionJSON
	var deleted int
	err := s.pool.QueryRow(ctx, `
      SELECT "collectionID", key, "dateAdded", "dateModified", version, deleted,
             "collectionName", "parentCollectionID"
      FROM collections WHERE key=$1`, key).Scan(
		&c.ID, &c.Key, &c.DateAdded, &c.DateModified, &c.Version, &deleted,
		&c.Name, &c.ParentCollectionID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	c.Deleted = deleted != 0
	return &c, nil
}

// ListCollections ports Collections.list().
func (s *Store) ListCollections(ctx context.Context) ([]CollectionJSON, error) {
	rows, err := s.pool.Query(ctx, `
      SELECT "collectionID", key, "dateAdded", "dateModified", version, deleted,
             "collectionName", "parentCollectionID"
      FROM collections WHERE deleted=0 ORDER BY "collectionName"`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []CollectionJSON{}
	for rows.Next() {
		var c CollectionJSON
		var deleted int
		if err := rows.Scan(&c.ID, &c.Key, &c.DateAdded, &c.DateModified, &c.Version, &deleted,
			&c.Name, &c.ParentCollectionID); err != nil {
			return nil, err
		}
		c.Deleted = deleted != 0
		out = append(out, c)
	}
	return out, rows.Err()
}

// CreateCollection ports new Collection({name,parentCollectionID}).save().
func (s *Store) CreateCollection(ctx context.Context, name string, parentKey string) (*CollectionJSON, error) {
	var parentID *int
	if parentKey != "" {
		parent, err := s.GetCollectionByKey(ctx, parentKey)
		if errors.Is(err, ErrNotFound) {
			return nil, fmt.Errorf("parent collection not found")
		}
		if err != nil {
			return nil, err
		}
		parentID = &parent.ID
	}
	key, err := GenerateKey()
	if err != nil {
		return nil, err
	}
	var id int
	if err := s.pool.QueryRow(ctx,
		`INSERT INTO collections("collectionName", "parentCollectionID", key)
         VALUES ($1,$2,$3) RETURNING "collectionID"`,
		name, parentID, key).Scan(&id); err != nil {
		return nil, err
	}
	return s.GetCollectionByKey(ctx, key)
}

// DeleteCollection ports Collection.delete().
func (s *Store) DeleteCollection(ctx context.Context, key string, permanent bool) error {
	c, err := s.GetCollectionByKey(ctx, key)
	if err != nil {
		return err
	}
	if permanent {
		_, err = s.pool.Exec(ctx, `DELETE FROM collections WHERE "collectionID"=$1`, c.ID)
		return err
	}
	_, err = s.pool.Exec(ctx,
		`UPDATE collections SET deleted=1, "dateModified"=$1 WHERE "collectionID"=$2`,
		nowUTC(), c.ID)
	return err
}

// AddItemToCollection ports Collection.addItem().
func (s *Store) AddItemToCollection(ctx context.Context, collectionKey, itemKey string) error {
	c, err := s.GetCollectionByKey(ctx, collectionKey)
	if errors.Is(err, ErrNotFound) {
		return fmt.Errorf("collection not found")
	}
	if err != nil {
		return err
	}
	var itemID int
	if err := s.pool.QueryRow(ctx, `SELECT "itemID" FROM items WHERE key=$1`, itemKey).Scan(&itemID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("item not found")
		}
		return err
	}
	_, err = s.pool.Exec(ctx, `
      INSERT INTO "collectionItems"("collectionID", "itemID", "orderIndex") VALUES ($1,$2,0)
      ON CONFLICT ("collectionID", "itemID") DO UPDATE SET "orderIndex"=EXCLUDED."orderIndex"`,
		c.ID, itemID)
	return err
}

// ListCollectionItems returns item keys and types in collection order.
func (s *Store) ListCollectionItems(ctx context.Context, collectionID int) ([]CollectionItem, error) {
	rows, err := s.pool.Query(ctx, `
      SELECT i.key, i."itemTypeID"
      FROM "collectionItems" ci
      JOIN items i ON i."itemID"=ci."itemID"
      WHERE ci."collectionID"=$1 AND i.deleted=0
      ORDER BY ci."orderIndex"`, collectionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []CollectionItem{}
	for rows.Next() {
		var it CollectionItem
		if err := rows.Scan(&it.Key, &it.ItemType); err != nil {
			return nil, err
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

// AllItemDois returns every DOI from non-deleted top-level items. The Merkle
// tree normalizes and de-duplicates them.
func (s *Store) AllItemDois(ctx context.Context) ([]string, error) {
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}
	if ids.DOI == 0 {
		return []string{}, nil
	}
	rows, err := s.pool.Query(ctx, `
      SELECT v.value
      FROM "itemData" d
      JOIN "itemDataValues" v ON v."valueID"=d."valueID"
      JOIN items i ON i."itemID"=d."itemID"
      WHERE d."fieldID"=$1 AND i.deleted=0 AND i."parentItemID" IS NULL`, ids.DOI)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var doi string
		if err := rows.Scan(&doi); err != nil {
			return nil, err
		}
		out = append(out, doi)
	}
	return out, rows.Err()
}
