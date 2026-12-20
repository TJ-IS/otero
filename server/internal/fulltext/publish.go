package fulltext

import (
	"bytes"
	"context"
	"crypto/md5"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
	"github.com/jackc/pgx/v5"
)

// A PDF remains at its own object key. Validate the attachment's historical
// MD5 if present, then pin the SHA-256 in the recovery manifest.
func pdfHashes(ctx context.Context, objects storage.Store, pdfs []store.ArchivePDF) (map[string]string, error) {
	out := map[string]string{}
	for _, pdf := range pdfs {
		r, size, err := objects.Open(ctx, pdf.Path)
		if err != nil {
			return nil, err
		}
		h, old := sha256.New(), md5.New()
		n, err := io.Copy(io.MultiWriter(h, old), r)
		r.Close()
		if err != nil {
			return nil, err
		}
		if n == 0 || n != size || pdf.MD5 != "" && !strings.EqualFold(pdf.MD5, hex.EncodeToString(old.Sum(nil))) {
			return nil, errors.New("PDF attachment checksum mismatch")
		}
		out[pdf.Path] = hex.EncodeToString(h.Sum(nil))
	}
	return out, nil
}

func (b *Bundle) upload(ctx context.Context, objects storage.Store, raw []byte) error {
	if b.ArchivePath == "" {
		return nil
	}
	if err := objects.Put(ctx, b.ArchivePath, bytes.NewReader(raw), int64(len(raw))); err != nil {
		return err
	}
	data, err := storage.ReadBytes(ctx, objects, b.ArchivePath, 0, 0, maxBundle)
	if err != nil {
		return err
	}
	_, err = Recover(b.Manifest.Key, b.Version, data)
	return err
}

var errChanged = errors.New("full text changed during archive operation")

func lockItem(ctx context.Context, tx pgx.Tx, item store.ArchiveItem, batch string) error {
	var state, modified, currentBatch, version string
	err := tx.QueryRow(ctx, `SELECT f.state,f."dateModified",coalesce(f."mineruBatchId",'')
		FROM "itemFullText" f JOIN items i USING("itemID") WHERE f."itemID"=$1 AND i.key=$2 FOR UPDATE OF f`, item.ID, item.Key).Scan(&state, &modified, &currentBatch)
	if err != nil {
		return err
	}
	if batch != "" {
		if currentBatch != batch || !activeState(state) {
			return errChanged
		}
		return nil
	}
	err = tx.QueryRow(ctx, `SELECT coalesce((SELECT version FROM "itemFullTextContent" WHERE "itemID"=$1 AND active),'')`, item.ID).Scan(&version)
	if err != nil {
		return err
	}
	if state != "done" || item.Modified != modified || item.Version != version {
		return errChanged
	}
	return nil
}

func activate(ctx context.Context, tx pgx.Tx, id int, b *Bundle) error {
	// Warmup rows have no independently recoverable ZIP. The verified final
	// archive supersedes them; its loose originals remain the rollback target.
	if _, err := tx.Exec(ctx, `DELETE FROM "itemFullTextContent" WHERE "itemID"=$1 AND "archivePath" IS NULL`, id); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE "itemFullTextContent" SET active=false,"retiredAt"=now() WHERE "itemID"=$1 AND active`, id); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `INSERT INTO "itemFullTextContent" ("itemID",version,"archivePath",manifest,"markdownGzip","v2Gzip","v1Gzip","legacyFiles")
		VALUES ($1,$2,NULLIF($3,''),$4,$5,$6,$7,$8) ON CONFLICT ("itemID",version) DO UPDATE SET active=true,"activatedAt"=now(),"retiredAt"=NULL,
		manifest=EXCLUDED.manifest,"markdownGzip"=EXCLUDED."markdownGzip","v2Gzip"=EXCLUDED."v2Gzip","v1Gzip"=EXCLUDED."v1Gzip",
		"legacyFiles"=COALESCE(EXCLUDED."legacyFiles","itemFullTextContent"."legacyFiles")`, id, b.Version, b.ArchivePath, b.Manifest, b.MarkdownGzip, b.V2Gzip, b.V1Gzip, b.LegacyFiles)
	return err
}

func finish(ctx context.Context, tx pgx.Tx, id int, b *Bundle) error {
	dir := storage.AssetDirForKey(b.Manifest.Key)
	md, err := b.markdown()
	if err != nil {
		return err
	}
	plain := MarkdownToPlain(string(md))
	_, err = tx.Exec(ctx, `UPDATE "itemFullText" SET state='done',"markdownPath"=$2,"assetDir"=$3,
		"extractedPages"=NULL,"totalPages"=NULL,"errCode"=NULL,"errMsg"=NULL,"completedAt"=$4,"dateModified"=$4,
		"plainText"=$5,tsv=to_tsvector('simple',$5),"indexedAt"=$4 WHERE "itemID"=$1`, id, path.Join(dir, b.Manifest.Markdown), dir, nowString(), plain)
	return err
}

func (b *Bundle) publish(ctx context.Context, db *store.Store, item store.ArchiveItem, batch string, reindex bool) error {
	defer db.InvalidateResourceStatistics()
	return pgx.BeginFunc(ctx, db.Pool(), func(tx pgx.Tx) error {
		if err := lockItem(ctx, tx, item, batch); err != nil {
			return err
		}
		if err := activate(ctx, tx, item.ID, b); err != nil {
			return err
		}
		if reindex {
			return finish(ctx, tx, item.ID, b)
		}
		return nil
	})
}

// PublishDirectory is shared by both MinerU workers. No database change is
// visible until the entire object has been read back and verified.
func PublishDirectory(ctx context.Context, db *store.Store, objects storage.Store, key, batch, dir, markdown string) error {
	if batch == "" {
		return errors.New("missing MinerU batch")
	}
	item, err := db.PendingArchive(ctx, key, batch)
	if err != nil {
		return err
	}
	pdfs, err := pdfHashes(ctx, objects, item.PDFs)
	if err != nil {
		return err
	}
	files := map[string][]byte{}
	var total int64
	err = fs.WalkDir(os.DirFS(dir), ".", func(name string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() {
			return nil
		}
		if !entry.Type().IsRegular() || !validMember(name) {
			return errors.New("unsafe MinerU member")
		}
		if debugFile(name) {
			return nil
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		total += info.Size()
		if total > maxBundle || info.Size() > maxEntry {
			return fmt.Errorf("oversized MinerU input: %s", name)
		}
		files[name], err = os.ReadFile(filepath.Join(dir, name))
		return err
	})
	if err != nil {
		return err
	}
	b, raw, err := buildBundle(key, markdown, files, false, false, pdfs)
	if err != nil {
		return err
	}
	if err = b.upload(ctx, objects, raw); err != nil {
		return err
	}
	return b.publish(ctx, db, item, batch, true)
}
