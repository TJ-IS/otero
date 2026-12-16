package store

import (
	"context"
	"fmt"
)

type ArchiveItem struct {
	ID                                          int
	Key, Markdown, Dir, Modified, Version, Path string
	PDFs                                        []ArchivePDF
}

type ArchivePDF struct {
	Path string `json:"path"`
	MD5  string `json:"md5"`
}

const archivePDFs = `coalesce((SELECT jsonb_agg(jsonb_build_object('path',a.path,'md5',coalesce(a.md5,'')) ORDER BY a."itemID")
	FROM "itemAttachments" a JOIN items child ON child."itemID"=a."itemID"
	WHERE a."parentItemID"=i."itemID" AND child.deleted=0 AND a.path IS NOT NULL
	AND (a."contentType" ILIKE '%pdf%' OR a.path ILIKE '%.pdf')),'[]'::jsonb)`

func (s *Store) PendingArchive(ctx context.Context, key, batch string) (ArchiveItem, error) {
	item := ArchiveItem{Key: key}
	err := s.pool.QueryRow(ctx, `SELECT i."itemID",`+archivePDFs+`
		FROM items i JOIN "itemFullText" f USING("itemID")
		WHERE i.key=$1 AND f."mineruBatchId"=$2 AND f.state IN ('pending','running','converting')`,
		key, batch).Scan(&item.ID, &item.PDFs)
	return item, err
}

// ArchiveItems uses exactly the same catalog and DOI restrictions as the open
// API. An explicitly supplied key cannot bypass those restrictions.
func (s *Store) ArchiveItems(ctx context.Context, action, key string, after, limit int) ([]ArchiveItem, error) {
	scopes, err := s.Scopes(ctx, "all")
	if err != nil {
		return nil, err
	}
	p := &queryParams{}
	where := visiblePredicate(WithScope(ctx, scopes[0]), p)
	if key != "" {
		where += " AND i.key=" + p.add(key)
	}
	switch action {
	case "warm":
		where += ` AND c.version IS NULL`
	case "migrate":
		where += ` AND c."archivePath" IS NULL`
	case "verify":
		where += ` AND c.version IS NOT NULL`
	case "rollback":
		where += ` AND c.version IS NOT NULL AND c."purgedAt" IS NULL
			AND (c."archivePath" IS NULL OR jsonb_typeof(c."legacyFiles")='object')`
	case "prune":
		where += ` AND c."archivePath" IS NOT NULL AND jsonb_typeof(c."legacyFiles")='object' AND c."activatedAt"<=now()-interval '30 days'`
	case "restore", "audit":
	default:
		return nil, fmt.Errorf("unknown archive action %s", action)
	}
	rows, err := s.pool.Query(ctx, `SELECT i."itemID",i.key,f."markdownPath",f."assetDir",f."dateModified",
		coalesce(c.version,''),coalesce(c."archivePath",''),`+archivePDFs+`
		FROM items i JOIN "itemFullText" f USING("itemID")
		LEFT JOIN "itemFullTextContent" c ON c."itemID"=i."itemID" AND c.active
		WHERE f.state='done' AND f."markdownPath" IS NOT NULL AND f."assetDir" IS NOT NULL AND `+where+`
		AND i."itemID">`+p.add(after)+` ORDER BY i."itemID" LIMIT `+p.add(limit), p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var items []ArchiveItem
	for rows.Next() {
		var item ArchiveItem
		if err := rows.Scan(&item.ID, &item.Key, &item.Markdown, &item.Dir, &item.Modified, &item.Version, &item.Path, &item.PDFs); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}
