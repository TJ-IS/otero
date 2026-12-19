// Package database upgrades the PostgreSQL schema and installs the item dictionaries.
package database

import (
	"context"
	_ "embed"
	"errors"
	"fmt"
	"log/slog"

	"github.com/TJ-IS/otero-go/internal/catalog"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const Version = 12

//go:embed schema.sql
var schema string

//go:embed additive.sql
var additions string

//go:embed trigram.sql
var indexes string

//go:embed seed.sql
var dictionaries string

func Migrate(ctx context.Context, pool *pgxpool.Pool, admins []string, seed bool) error {
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		if err := catalog.Lock(ctx, tx); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, schema); err != nil {
			return fmt.Errorf("schema: %w", err)
		}
		var previous int
		if err := tx.QueryRow(ctx, `SELECT coalesce(max(version),0) FROM "schemaVersion"`).Scan(&previous); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, additions); err != nil {
			return err
		}
		// An unavailable extension must not abort the surrounding transaction.
		err := pgx.BeginFunc(ctx, tx, func(sp pgx.Tx) error {
			_, err := sp.Exec(ctx, "CREATE EXTENSION IF NOT EXISTS pg_trgm")
			return err
		})
		if err != nil {
			var pgerr *pgconn.PgError
			if !errors.As(err, &pgerr) || (pgerr.Code != "42501" && pgerr.Code != "0A000" && pgerr.Code != "58P01") {
				return err
			}
			slog.Warn("pg_trgm unavailable, skipping trigram indexes", "reason", err)
		} else if _, err := tx.Exec(ctx, indexes); err != nil {
			return err
		}
		if previous < 11 {
			if err := catalog.Initialize(ctx, tx); err != nil {
				return fmt.Errorf("catalog: %w", err)
			}
		}
		if previous < Version {
			if _, err := tx.Exec(ctx, `INSERT INTO "schemaVersion"(version) VALUES($1)`, Version); err != nil {
				return err
			}
		}
		for _, address := range admins {
			if _, err := tx.Exec(ctx, `INSERT INTO accounts(address,role,"createdAt")
    VALUES(lower($1),'admin',to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS'))
    ON CONFLICT(address) DO UPDATE SET role='admin' WHERE accounts.role<>'admin'`, address); err != nil {
				return err
			}
		}
		if seed {
			if _, err := tx.Exec(ctx, dictionaries); err != nil {
				return fmt.Errorf("seed: %w", err)
			}
		}
		return nil
	})
}
