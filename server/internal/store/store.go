// Package store is the PostgreSQL access layer.
//
// Phase 1 keeps the SQL byte-for-byte identical to the Node implementation so
// any latency difference is attributable to the runtime, not the query plan.
package store

import (
	"context"
	"fmt"
	"sync/atomic"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Store wraps the connection pool.
type Store struct {
	pool     *pgxpool.Pool
	revision atomic.Uint64
}

// New opens a pool and verifies connectivity.
func New(ctx context.Context, dsn string) (*Store, error) {
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, fmt.Errorf("parse DATABASE_URL: %w", err)
	}
	// Match the Node pool: remote links drop, so do not hold idle sockets forever.
	cfg.MaxConns = 10
	cfg.ConnConfig.RuntimeParams["search_path"] = "public"

	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("create pool: %w", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping database: %w", err)
	}
	return &Store{pool: pool}, nil
}

// Close releases the pool.
func (s *Store) Close() { s.pool.Close() }

// Pool exposes the underlying pool for generated query code.
func (s *Store) Pool() *pgxpool.Pool { return s.pool }

func (s *Store) InvalidateStatistics() { s.revision.Add(1) }
func (s *Store) StatsRevision() uint64 { return s.revision.Load() }
