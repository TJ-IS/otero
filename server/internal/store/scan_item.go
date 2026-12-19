package store

import (
	"encoding/json"
	"fmt"
	"strconv"

	"github.com/jackc/pgx/v5"
)

// scanItemRow reads the hydrated item row by column name.
//
// It works on the raw wire bytes (rows.RawValues) rather than decoded values,
// because pgx decodes json/jsonb into Go maps, which loses key order. The
// contract test compares response bodies byte-for-byte, and the Node server
// emits `fields` in the order PostgreSQL aggregated it.
//
// Scanning by name (rather than position) is deliberate: the SELECT starts with
// `i.*`, so adding a column to items would silently shift a positional scan.
//
// rows.RawValues() is only valid after rows.Next() has advanced to a row, which
// the caller guarantees.
func scanItemRow(rows pgx.Rows) (ItemJSON, int, error) {
	var it ItemJSON

	rawValues := rows.RawValues()
	byName := make(map[string][]byte, len(rawValues))
	for i, fd := range rows.FieldDescriptions() {
		byName[string(fd.Name)] = rawValues[i]
	}

	str := func(name string) string {
		b, ok := byName[name]
		if !ok || b == nil {
			return ""
		}
		return string(b)
	}
	// RawValues are in the wire format (binary for int4/int8), so numeric
	// columns must be decoded rather than parsed as text.
	num := func(name string) int64 {
		b, ok := byName[name]
		if !ok || b == nil {
			return 0
		}
		switch len(b) {
		case 2: // int2
			return int64(int16(uint16(b[0])<<8 | uint16(b[1])))
		case 4: // int4
			return int64(int32(uint32(b[0])<<24 | uint32(b[1])<<16 | uint32(b[2])<<8 | uint32(b[3])))
		case 8: // int8
			var v int64
			for _, x := range b {
				v = v<<8 | int64(x)
			}
			return v
		}
		n, err := strconv.ParseInt(string(b), 10, 64)
		if err != nil {
			return 0
		}
		return n
	}
	// toJson wraps a raw json/jsonb column as-is so key order survives.
	toJSON := func(name string) json.RawMessage {
		b := byName[name]
		if b == nil || len(b) == 0 {
			return nil
		}
		return json.RawMessage(b)
	}

	it.ID = int(num("itemID"))
	it.JournalID = int(num("journal_id"))
	it.Key = str("key")
	it.DateAdded = str("dateAdded")
	it.DateModified = str("dateModified")
	it.Version = int(num("version"))
	it.Deleted = num("deleted") != 0
	it.ItemType = str("itemTypeName")

	if byName["parentItemID"] != nil {
		parent := int(num("parentItemID"))
		it.ParentItemID = &parent
	}

	fieldsRaw := toJSON("fields")
	if fieldsRaw != nil {
		it.Fields = &OrderedObject{}
		if err := it.Fields.UnmarshalJSON(fieldsRaw); err != nil {
			return it, 0, fmt.Errorf("decode fields: %w", err)
		}
	}
	if it.Fields == nil {
		it.Fields = NewOrderedObject()
	}

	if creatorsRaw := toJSON("creators"); creatorsRaw != nil {
		if err := json.Unmarshal(creatorsRaw, &it.Creators); err != nil {
			return it, 0, fmt.Errorf("decode creators: %w", err)
		}
	}
	if it.Creators == nil {
		it.Creators = []Creator{}
	}

	if fields := toJSON("matchedFields"); fields != nil {
		if err := json.Unmarshal(fields, &it.MatchedFields); err != nil {
			return it, 0, fmt.Errorf("decode matched fields: %w", err)
		}
		it.Preview = str("preview")
	}
	// Search responses add fulltextHit/fulltextSnippet. The Node side only
	// includes them when the snippet is non-empty or the hit is true.
	snippet := str("fulltextSnippet")
	hit := str("fulltextHit") == "\x01" || str("fulltextHit") == "t"
	if hit || snippet != "" {
		it.SearchMatch = &SearchMatch{FulltextHit: hit}
		if snippet != "" {
			it.SearchMatch.FulltextSnippet = &snippet
		}
	}

	return it, int(num("_total")), nil
}
