package store

import (
	"context"
)

// Load the current dictionaries for each mutation so newly seeded fields are available.
type schemaCatalog struct {
	itemTypes    map[string]int
	fields       map[string]int
	creatorTypes map[string]int
	allowed      map[int]map[int]bool
}

func (s *Store) loadSchemaCatalog(ctx context.Context) (*schemaCatalog, error) {
	c := &schemaCatalog{
		itemTypes:    map[string]int{},
		fields:       map[string]int{},
		creatorTypes: map[string]int{},
		allowed:      map[int]map[int]bool{},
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
