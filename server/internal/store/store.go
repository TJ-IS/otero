// Package store is the PostgreSQL access layer.
package store

import (
	"context"
	"fmt"
	"math"
	"os"
	"strconv"
	"sync/atomic"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Both a connection pool and a transaction can execute repository queries.
type database interface {
	Begin(context.Context) (pgx.Tx, error)
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
	Query(context.Context, string, ...any) (pgx.Rows, error)
	QueryRow(context.Context, string, ...any) pgx.Row
}

type Store struct {
	pool             database
	connections      *pgxpool.Pool
	legacySearch     bool
	revision         atomic.Uint64
	resourceRevision atomic.Uint64
}

// New opens a pool and verifies connectivity.
func New(ctx context.Context, dsn string) (*Store, error) {
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, fmt.Errorf("parse DATABASE_URL: %w", err)
	}
	mode := os.Getenv("OTERO_SEARCH_PIPELINE")
	if mode != "" && mode != "staged" && mode != "legacy" {
		return nil, fmt.Errorf("OTERO_SEARCH_PIPELINE must be staged or legacy")
	}
	cost := 1.1
	if raw := os.Getenv("OTERO_PG_RANDOM_PAGE_COST"); raw != "" {
		cost, err = strconv.ParseFloat(raw, 64)
		if err != nil || math.IsInf(cost, 0) || math.IsNaN(cost) || cost <= 0 {
			return nil, fmt.Errorf("OTERO_PG_RANDOM_PAGE_COST must be a positive number")
		}
	}
	cfg.MaxConns = 10
	cfg.ConnConfig.RuntimeParams["search_path"] = "public"
	// Apply to each physical connection, including replacements after a reconnect.
	cfg.AfterConnect = func(ctx context.Context, conn *pgx.Conn) error {
		_, err := conn.Exec(ctx, `SELECT set_config('random_page_cost', $1, false)`, strconv.FormatFloat(cost, 'f', -1, 64))
		return err
	}

	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("create pool: %w", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping database: %w", err)
	}
	return &Store{pool: pool, connections: pool, legacySearch: mode == "legacy"}, nil
}

// Close releases the pool.
func (s *Store) Close() { s.connections.Close() }

// Pool exposes the underlying pool for generated query code.
func (s *Store) Pool() *pgxpool.Pool { return s.connections }

func (s *Store) InvalidateStatistics() {
	s.revision.Add(1)
	s.resourceRevision.Add(1)
}

func (s *Store) InvalidateResourceStatistics() { s.resourceRevision.Add(1) }
func (s *Store) StatsRevision() uint64         { return s.revision.Load() }
func (s *Store) ResourceStatsRevision() uint64 { return s.resourceRevision.Load() }
