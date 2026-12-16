package fulltext

import (
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"maps"
	"path"
	"reflect"
	"strings"
	"sync"

	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
	"github.com/jackc/pgx/v5"
	"golang.org/x/sync/errgroup"
)

type migration struct {
	db      *store.Store
	objects storage.Store
	apply   bool
}

func (m migration) source(ctx context.Context, item store.ArchiveItem, warm bool) (map[string][]byte, error) {
	if item.Dir != storage.AssetDirForKey(item.Key) || !strings.HasPrefix(item.Markdown, item.Dir+"/") {
		return nil, errors.New("unexpected fulltext root")
	}
	entries, err := m.objects.ListInfo(ctx, item.Dir)
	if err != nil {
		return nil, err
	}
	var total int64
	var names []string
	for _, entry := range entries {
		name := strings.TrimPrefix(entry.Name, item.Dir+"/")
		if strings.HasPrefix(name, archiveDir+"/") {
			continue
		}
		if warm && entry.Name != item.Markdown && PickList([]string{name}, true) == "" && PickList([]string{name}, false) == "" {
			continue
		}
		if !validMember(name) || entry.Size < 0 || entry.Size > maxEntry || total+entry.Size > maxBundle {
			return nil, errors.New("invalid loose member")
		}
		total += entry.Size
		names = append(names, name)
	}
	var mu sync.Mutex
	files := map[string][]byte{}
	group, ctx := errgroup.WithContext(ctx)
	group.SetLimit(4)
	for _, name := range names {
		if ctx.Err() != nil {
			break
		}
		group.Go(func() error {
			data, err := storage.ReadBytes(ctx, m.objects, path.Join(item.Dir, name), 0, 0, maxEntry)
			if err != nil {
				return err
			}
			mu.Lock()
			files[name] = data
			mu.Unlock()
			return nil
		})
	}
	return files, group.Wait()
}

func (m migration) migrate(ctx context.Context, item store.ArchiveItem, warm bool) (*Bundle, int64, error) {
	files, err := m.source(ctx, item, warm)
	if err != nil {
		return nil, 0, err
	}
	var pdfs map[string]string
	if !warm {
		pdfs, err = pdfHashes(ctx, m.objects, item.PDFs)
		if err != nil {
			return nil, 0, err
		}
	}
	md := strings.TrimPrefix(item.Markdown, item.Dir+"/")
	b, data, err := buildBundle(item.Key, md, files, warm, true, pdfs)
	if err != nil {
		return nil, 0, err
	}
	if !warm && !m.apply {
		if _, err := Recover(item.Key, b.Version, data); err != nil {
			return nil, 0, err
		}
	}
	if item.Version != "" {
		stage, err := m.active(ctx, item)
		if err != nil {
			return nil, 0, err
		}
		for name, entry := range stage.Manifest.Files {
			if entry.SHA256 != b.LegacyFiles[name] {
				return nil, 0, errChanged
			}
		}
	}
	if m.apply {
		if err := b.upload(ctx, m.objects, data); err != nil {
			return nil, 0, err
		}
		if err := b.publish(ctx, m.db, item, "", false); err != nil {
			return nil, 0, err
		}
	}
	return b, int64(len(data)), nil
}

func (m migration) active(ctx context.Context, item store.ArchiveItem) (*Bundle, error) {
	b := &Bundle{Version: item.Version, ArchivePath: item.Path}
	err := m.db.Pool().QueryRow(ctx, `SELECT manifest,"markdownGzip","v2Gzip","v1Gzip","legacyFiles" FROM "itemFullTextContent"
		WHERE "itemID"=$1 AND version=$2 AND active`, item.ID, item.Version).Scan(&b.Manifest, &b.MarkdownGzip, &b.V2Gzip, &b.V1Gzip, &b.LegacyFiles)
	if err != nil {
		return nil, err
	}
	if b.Manifest.Key != item.Key || path.Join(item.Dir, b.Manifest.Markdown) != item.Markdown {
		return nil, errChanged
	}
	if _, err = b.markdown(); err != nil {
		return nil, err
	}
	if name := b.Manifest.v2Name(); name != "" {
		raw, err := b.Manifest.Files[name].gunzip(b.V2Gzip)
		if err != nil {
			return nil, err
		}
		if name == b.Manifest.Structure {
			if _, err := DecodeBlocks(name, raw); err != nil {
				return nil, err
			}
		}
	}
	if name := b.Manifest.Structure; name != "" && !strings.HasSuffix(name, "_v2.json") {
		raw, err := b.Manifest.Files[name].gunzip(b.V1Gzip)
		if err != nil {
			return nil, err
		}
		if _, err := DecodeBlocks(name, raw); err != nil {
			return nil, err
		}
	}
	return b, nil
}

func (m migration) recover(ctx context.Context, item store.ArchiveItem, version string) (*Bundle, error) {
	if _, err := hex.DecodeString(version); err != nil || len(version) != 64 {
		return nil, errors.New("expected ZIP SHA-256 version")
	}
	name := archivePath(item.Key, version)
	raw, err := storage.ReadBytes(ctx, m.objects, name, 0, 0, maxBundle)
	if err != nil {
		return nil, err
	}
	b, err := Recover(item.Key, version, raw)
	if err != nil {
		return nil, err
	}
	pdfs, err := pdfHashes(ctx, m.objects, item.PDFs)
	if err != nil {
		return nil, err
	}
	if len(b.Manifest.PDFs) > 0 && !maps.Equal(pdfs, b.Manifest.PDFs) {
		return nil, errors.New("PDF differs from archive manifest")
	}
	// Exercise the exact range-based read path in addition to checking all
	// member hashes during the full recovery drill above.
	for name, e := range b.Manifest.Files {
		if strings.Contains("/"+name, "/images/") {
			if _, err := e.read(ctx, m.objects, b.ArchivePath); err != nil {
				return nil, err
			}
			break
		}
	}
	return b, nil
}

func (m migration) verify(ctx context.Context, item store.ArchiveItem) (*Bundle, error) {
	b, err := m.active(ctx, item)
	if err != nil {
		return nil, err
	}
	if item.Path == "" {
		return b, m.checkLoose(ctx, item, b, false)
	}
	remote, err := m.recover(ctx, item, item.Version)
	if err != nil {
		return nil, err
	}
	if remote.ArchivePath != b.ArchivePath || !reflect.DeepEqual(remote.Manifest, b.Manifest) {
		return nil, errors.New("online and archived manifests differ")
	}
	return b, nil
}

func (m migration) checkLoose(ctx context.Context, item store.ArchiveItem, b *Bundle, remove bool) error {
	hashes := b.LegacyFiles
	if item.Path == "" {
		hashes = map[string]string{}
		for name, e := range b.Manifest.Files {
			hashes[name] = e.SHA256
		}
	}
	if hashes[b.Manifest.Markdown] == "" || item.Dir != storage.AssetDirForKey(item.Key) {
		return errors.New("no verified loose copy")
	}
	for name, hash := range hashes {
		if !validMember(name) {
			return errors.New("unsafe legacy name")
		}
		object := path.Join(item.Dir, name)
		data, err := storage.ReadBytes(ctx, m.objects, object, 0, 0, maxEntry)
		if remove && errors.Is(err, storage.ErrNotFound) {
			continue
		}
		if err != nil {
			return err
		}
		if digest(data) != hash {
			return fmt.Errorf("changed legacy member %q", name)
		}
		if remove {
			if err := m.objects.Delete(ctx, object); err != nil {
				return err
			}
		}
	}
	return nil
}

func (m migration) rollback(ctx context.Context, item store.ArchiveItem) error {
	b, err := m.active(ctx, item)
	if err != nil {
		return err
	}
	if err = m.checkLoose(ctx, item, b, false); err != nil {
		return err
	}
	if !m.apply {
		return nil
	}
	return pgx.BeginFunc(ctx, m.db.Pool(), func(tx pgx.Tx) error {
		if err := lockItem(ctx, tx, item, ""); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE "itemFullTextContent" SET active=false,"retiredAt"=now()
			WHERE "itemID"=$1 AND version=$2 AND active AND "purgedAt" IS NULL`, item.ID, item.Version)
		if err == nil && tag.RowsAffected() != 1 {
			return errChanged
		}
		return err
	})
}

func (m migration) prune(ctx context.Context, item store.ArchiveItem) error {
	b, err := m.verify(ctx, item)
	if err != nil {
		return err
	}
	if !m.apply {
		return m.checkLoose(ctx, item, b, false)
	}
	// Mark the loose copy unavailable for rollback *before* the first remote
	// deletion. An interrupted run can resume using the same hash allowlist.
	err = pgx.BeginFunc(ctx, m.db.Pool(), func(tx pgx.Tx) error {
		if err := lockItem(ctx, tx, item, ""); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE "itemFullTextContent" SET "purgedAt"=coalesce("purgedAt",now())
			WHERE "itemID"=$1 AND version=$2 AND active AND "archivePath" IS NOT NULL AND "legacyFiles" IS NOT NULL
			AND "activatedAt"<=now()-interval '30 days'`, item.ID, item.Version)
		if err == nil && tag.RowsAffected() != 1 {
			return errChanged
		}
		return err
	})
	if err != nil {
		return err
	}
	if err = m.checkLoose(ctx, item, b, true); err != nil {
		return err
	}
	_, err = m.db.Pool().Exec(ctx, `UPDATE "itemFullTextContent" SET "legacyFiles"=NULL WHERE "itemID"=$1 AND version=$2 AND "purgedAt" IS NOT NULL`, item.ID, item.Version)
	return err
}
