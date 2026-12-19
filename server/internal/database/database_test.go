package database

import (
	"context"
	"crypto/rand"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/sync/errgroup"
)

func TestConcurrentUpgrade(t *testing.T) {
	dsn := os.Getenv("OTERO_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set OTERO_TEST_DATABASE_URL")
	}
	ctx := t.Context()
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	schemaName := "migration_" + rand.Text()
	identifier := pgx.Identifier{schemaName}.Sanitize()
	cfg.ConnConfig.RuntimeParams["search_path"] = identifier + ", public"
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if _, err = pool.Exec(ctx, "CREATE SCHEMA "+identifier); err != nil {
		t.Fatal(err)
	}
	defer pool.Exec(context.Background(), "DROP SCHEMA "+identifier+" CASCADE")
	if err = Migrate(ctx, pool, nil, true); err != nil {
		t.Fatal(err)
	}
	// Recreate the missing columns of an older installation in a private schema.
	_, err = pool.Exec(ctx, `UPDATE "schemaVersion" SET version=10;
 DROP TABLE "itemFullTextContent";
 DROP VIEW catalog_members;
 ALTER TABLE journal_lists DROP COLUMN pinned_label;
 ALTER TABLE journal_list_members DROP COLUMN position;
 ALTER TABLE "itemFullText" DROP COLUMN tsv;`)
	if err != nil {
		t.Fatal(err)
	}
	var group errgroup.Group
	for range 2 {
		group.Go(func() error { return Migrate(ctx, pool, []string{"fixture"}, true) })
	}
	if err = group.Wait(); err != nil {
		t.Fatal(err)
	}
	var ok bool
	err = pool.QueryRow(ctx, `SELECT (SELECT max(version) FROM "schemaVersion")=$1
  AND (SELECT count(*) FROM fields)=37 AND (SELECT count(*) FROM "itemTypes")=8
  AND (SELECT count(*) FROM "creatorTypes")=11
  AND (SELECT count(*) FROM catalog_members WHERE scope='ais')=11
  AND (SELECT count(*) FROM accounts WHERE address='fixture' AND role='admin')=1
  AND NOT EXISTS (SELECT FROM "itemFullTextContent")`, Version).Scan(&ok)
	if err != nil || !ok {
		t.Fatalf("schema invariant failed: %v", err)
	}
}
