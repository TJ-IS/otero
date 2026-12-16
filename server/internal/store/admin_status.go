package store

import (
	"context"
	"encoding/json"
	"sort"
	"strings"
	"time"
)

// PostgresTableSize is one row in the admin status table list.
type PostgresTableSize struct {
	SchemaName string `json:"schemaname"`
	TableName  string `json:"tablename"`
	Size       string `json:"size"`
	SizeBytes  int64  `json:"size_bytes"`
}

// PostgresConnections is the pg_stat_activity summary.
type PostgresConnections struct {
	TotalConnections  int `json:"total_connections"`
	ActiveConnections int `json:"active_connections"`
	IdleConnections   int `json:"idle_connections"`
}

// PostgresItemStats is the item/attachment count summary.
type PostgresItemStats struct {
	TotalItems   int `json:"total_items"`
	ActiveItems  int `json:"active_items"`
	DeletedItems int `json:"deleted_items"`
}

type PostgresAttachmentStats struct {
	TotalAttachments int `json:"total_attachments"`
}

// PostgresSnapshot is the raw data behind /api/admin/status/postgres.
type PostgresSnapshot struct {
	Version         string
	ServerTime      time.Time
	DBSize          string
	DBSizeBytes     int64
	Connections     *PostgresConnections
	Tables          []PostgresTableSize
	SchemaVersion   *int
	SchemaAppliedAt *string
	Items           PostgresItemStats
	Attachments     PostgresAttachmentStats
}

// PostgresSnapshot ports getPostgresSnapshot()'s single-round-trip query.
func (s *Store) PostgresSnapshot(ctx context.Context) (PostgresSnapshot, error) {
	var (
		out                       PostgresSnapshot
		connectionsRaw, tablesRaw []byte
		itemsRaw, attachmentsRaw  []byte
	)
	err := s.pool.QueryRow(ctx, `
    WITH table_sizes AS (
      SELECT n.nspname AS schemaname, c.relname AS tablename,
             pg_size_pretty(pg_total_relation_size(c.oid)) AS size,
             pg_total_relation_size(c.oid) AS size_bytes
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
      ORDER BY pg_total_relation_size(c.oid) DESC
      LIMIT 10
    )
    SELECT
      version() AS version,
      NOW() AT TIME ZONE 'UTC' AS server_time,
      pg_size_pretty(pg_database_size(current_database())) AS db_size,
      pg_database_size(current_database()) AS db_size_bytes,
      (
        SELECT json_build_object(
          'total_connections', count(*),
          'active_connections', count(*) FILTER (WHERE state = 'active'),
          'idle_connections', count(*) FILTER (WHERE state = 'idle')
        )
        FROM pg_stat_activity
        WHERE datname = current_database()
      ) AS connections,
      COALESCE(
        (SELECT json_agg(row_to_json(t) ORDER BY t.size_bytes DESC) FROM table_sizes t),
        '[]'::json
      ) AS tables,
      (SELECT version FROM "schemaVersion" ORDER BY version DESC LIMIT 1) AS schema_version,
      (SELECT "appliedAt" FROM "schemaVersion" ORDER BY version DESC LIMIT 1) AS schema_applied_at,
      (
        SELECT json_build_object(
          'total_items', count(*),
          'active_items', count(*) FILTER (WHERE deleted = 0),
          'deleted_items', count(*) FILTER (WHERE deleted = 1)
        )
        FROM items
      ) AS item_stats,
      (
        SELECT json_build_object('total_attachments', count(*))
        FROM "itemAttachments"
      ) AS attachment_stats`,
	).Scan(
		&out.Version, &out.ServerTime, &out.DBSize, &out.DBSizeBytes,
		&connectionsRaw, &tablesRaw, &out.SchemaVersion, &out.SchemaAppliedAt,
		&itemsRaw, &attachmentsRaw,
	)
	if err != nil {
		return out, err
	}
	if len(connectionsRaw) > 0 {
		out.Connections = &PostgresConnections{}
		if err := json.Unmarshal(connectionsRaw, out.Connections); err != nil {
			return out, err
		}
	}
	if len(tablesRaw) > 0 {
		if err := json.Unmarshal(tablesRaw, &out.Tables); err != nil {
			return out, err
		}
	}
	if len(itemsRaw) > 0 {
		if err := json.Unmarshal(itemsRaw, &out.Items); err != nil {
			return out, err
		}
	}
	if len(attachmentsRaw) > 0 {
		if err := json.Unmarshal(attachmentsRaw, &out.Attachments); err != nil {
			return out, err
		}
	}
	return out, nil
}

// PoolStats is the subset of pgxpool.Stat the status page displays.
type PoolStats struct {
	TotalCount   int32
	IdleCount    int32
	WaitingCount int32
}

// PoolStats returns current pool counters.
func (s *Store) PoolStats() PoolStats {
	stats := s.Pool().Stat()
	return PoolStats{TotalCount: stats.TotalConns(), IdleCount: stats.IdleConns()}
}

// DSN returns the connection string supplied to pgx.
func (s *Store) DSN() string {
	return s.Pool().Config().ConnString()
}

// StorageReference is one database-owned object or directory prefix.
type StorageReference struct {
	Key     string
	Deleted bool
	Type    string
}

// StorageReferences ports buildDbReferenceSets().
func (s *Store) StorageReferences(ctx context.Context) (map[string]StorageReference, map[string]StorageReference, error) {
	exact := map[string]StorageReference{}
	prefixes := map[string]StorageReference{}

	rows, err := s.pool.Query(ctx, `
      SELECT i.key, a.path, i.deleted
      FROM "itemAttachments" a
      JOIN items i ON i."itemID" = a."itemID"
      WHERE a.path IS NOT NULL AND a.path <> ''`)
	if err != nil {
		return nil, nil, err
	}
	for rows.Next() {
		var key, path string
		var deleted int
		if err := rows.Scan(&key, &path, &deleted); err != nil {
			rows.Close()
			return nil, nil, err
		}
		exact[NormalizeObjectName(path)] = StorageReference{
			Key: key, Deleted: deleted != 0, Type: "attachment",
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}

	rows, err = s.pool.Query(ctx, `
      SELECT i.key, i.deleted, coalesce(c."archivePath",f."markdownPath"), f."assetDir"
      FROM "itemFullText" f
      JOIN items i ON i."itemID" = f."itemID"
      LEFT JOIN "itemFullTextContent" c ON c."itemID"=f."itemID" AND c.active
      WHERE c."archivePath" IS NOT NULL OR (f."markdownPath" IS NOT NULL AND f."markdownPath" <> '')
         OR (f."assetDir" IS NOT NULL AND f."assetDir" <> '')`)
	if err != nil {
		if strings.Contains(err.Error(), "does not exist") {
			return exact, prefixes, nil
		}
		return nil, nil, err
	}
	for rows.Next() {
		var key string
		var deleted int
		var markdownPath, assetDir *string
		if err := rows.Scan(&key, &deleted, &markdownPath, &assetDir); err != nil {
			rows.Close()
			return nil, nil, err
		}
		meta := StorageReference{Key: key, Deleted: deleted != 0, Type: "fulltext"}
		if markdownPath != nil && *markdownPath != "" {
			exact[NormalizeObjectName(*markdownPath)] = meta
		}
		if assetDir != nil && *assetDir != "" {
			prefixes[NormalizePrefix(*assetDir)] = meta
		}
	}
	rows.Close()
	return exact, prefixes, rows.Err()
}

// NormalizeObjectName mirrors normalizeObjectName().
func NormalizeObjectName(value string) string {
	value = strings.ReplaceAll(value, `\`, "/")
	return strings.TrimLeft(value, "/")
}

// NormalizePrefix mirrors normalizePrefix().
func NormalizePrefix(value string) string {
	return strings.TrimRight(NormalizeObjectName(value), "/") + "/"
}

// SortTableSizes makes admin status deterministic even if PostgreSQL returns a
// tie for size_bytes.
func SortTableSizes(tables []PostgresTableSize) {
	sort.SliceStable(tables, func(i, j int) bool {
		return tables[i].SizeBytes > tables[j].SizeBytes
	})
}
