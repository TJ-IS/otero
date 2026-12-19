package store

import (
	"context"
)

// AttachmentJSON is Attachment.toJSON().
type AttachmentJSON struct {
	ItemJSON
	LinkMode    int     `json:"linkMode"`
	ContentType *string `json:"contentType"`
	Path        *string `json:"path"`
	MD5         *string `json:"md5"`
	MTime       *int64  `json:"mtime"`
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
    WHERE a."parentItemID"=$1 AND i.deleted = 0 ORDER BY i."dateAdded", i."itemID"`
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
