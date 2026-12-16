package fulltext

import (
	"bytes"
	"context"
	"errors"
	"io"
	"path"
	"strings"

	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
	"github.com/jackc/pgx/v5"
)

type Reader struct {
	DB      *store.Store
	Objects storage.Store
	Images  *storage.Cache
}

// Select only the requested compressed column. No tsvector, plain text or
// image metadata is transferred when reading a Markdown or structure page.
func (r Reader) text(ctx context.Context, key, field string) ([]byte, string, bool, error) {
	var name, archive string
	var entry Entry
	var data []byte
	err := r.DB.Pool().QueryRow(ctx, `SELECT COALESCE(c.manifest->>$2,''),
		COALESCE(c."archivePath",''), COALESCE(c.manifest->'files'->(c.manifest->>$2),'{}'::jsonb),
		CASE WHEN $2='markdown' THEN c."markdownGzip" ELSE coalesce(c."v1Gzip",c."v2Gzip") END
		FROM items i JOIN "itemFullTextContent" c USING("itemID") JOIN "itemFullText" f USING("itemID")
		WHERE i.key=$1 AND c.active AND f.state='done'`, key, field).Scan(&name, &archive, &entry, &data)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, "", false, nil
	}
	if err != nil || name == "" {
		return nil, "", true, err
	}
	raw, err := entry.gunzip(data)
	if err != nil {
		if archive != "" {
			raw, err = entry.read(ctx, r.Objects, archive)
		} else {
			raw, err = storage.ReadBytes(ctx, r.Objects, path.Join(storage.AssetDirForKey(key), name), 0, 0, maxEntry)
			if err == nil {
				err = entry.check(raw)
			}
		}
	}
	return raw, name, true, err
}

func (r Reader) Markdown(ctx context.Context, key, legacy string) ([]byte, error) {
	raw, _, found, err := r.text(ctx, key, "markdown")
	if err != nil || found {
		return raw, err
	}
	return storage.ReadBytes(ctx, r.Objects, legacy, 0, 0, maxEntry)
}

func (r Reader) Blocks(ctx context.Context, key string) ([]Block, string, error) {
	raw, name, found, err := r.text(ctx, key, "structure")
	if err != nil {
		return nil, "", err
	}
	if !found {
		prefix := storage.AssetDirForKey(key)
		names, err := r.Objects.List(ctx, prefix)
		if err != nil {
			return nil, "", err
		}
		selected := PickList(names, false)
		if selected == "" {
			selected = PickList(names, true)
		}
		if selected == "" {
			return nil, "", nil
		}
		name = strings.TrimPrefix(selected, prefix+"/")
		raw, err = storage.ReadBytes(ctx, r.Objects, selected, 0, 0, maxEntry)
		if err != nil {
			return nil, "", err
		}
	}
	if name == "" {
		return nil, "", nil
	}
	blocks, err := DecodeBlocks(name, raw)
	return blocks, path.Dir(name), err
}

func (r Reader) Asset(ctx context.Context, key, name string) (io.ReadCloser, int64, error) {
	if !validMember(name) {
		return nil, 0, storage.ErrNotFound
	}
	var archive, version string
	var entry *Entry
	var legacyList bool
	err := r.DB.Pool().QueryRow(ctx, `SELECT c."archivePath",c.version,
		COALESCE(c.manifest->>'legacyList'=$2,false),
		c.manifest->'files'->(CASE WHEN c.manifest->>'legacyList'=$2 THEN c.manifest->>'structure' ELSE $2 END)
		FROM items i JOIN "itemFullTextContent" c USING("itemID")
		WHERE i.key=$1 AND c.active AND c."archivePath" IS NOT NULL`, key, name).Scan(&archive, &version, &legacyList, &entry)
	if errors.Is(err, pgx.ErrNoRows) {
		return r.Objects.Open(ctx, path.Join(storage.AssetDirForKey(key), name))
	}
	if err != nil {
		return nil, 0, err
	}
	if entry == nil {
		return nil, 0, storage.ErrNotFound
	}
	load := func(ctx context.Context) (io.ReadCloser, int64, error) {
		raw, err := entry.read(ctx, r.Objects, archive)
		if err == nil && legacyList {
			raw, err = ProjectV2(raw)
		}
		if err != nil {
			return nil, 0, err
		}
		return io.NopCloser(bytes.NewReader(raw)), int64(len(raw)), nil
	}
	if strings.Contains("/"+name, "/images/") {
		return r.Images.Open(ctx, version+":"+entry.SHA256, load)
	}
	return load(ctx)
}
