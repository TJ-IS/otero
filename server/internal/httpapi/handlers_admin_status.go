package httpapi

import (
	"context"
	"net/http"
	"net/url"
	"runtime"
	"strings"
	"time"

	"github.com/TJ-IS/otero-go/internal/store"
)

type adminPoolStats struct {
	TotalCount   int32 `json:"totalCount"`
	IdleCount    int32 `json:"idleCount"`
	WaitingCount int32 `json:"waitingCount"`
}

type adminPostgresConnection struct {
	URL       string          `json:"url"`
	PoolStats *adminPoolStats `json:"poolStats,omitempty"`
}

type adminPostgresServer struct {
	Version    string `json:"version"`
	ServerTime any    `json:"serverTime"`
}

type adminPostgresDatabase struct {
	Name            string  `json:"name"`
	Size            string  `json:"size"`
	SizeBytes       int64   `json:"sizeBytes"`
	SchemaVersion   *int    `json:"schemaVersion"`
	SchemaAppliedAt *string `json:"schemaAppliedAt"`
}

type adminSystemStatistics struct {
	Items       store.PostgresItemStats       `json:"items"`
	Attachments store.PostgresAttachmentStats `json:"attachments"`
}

type adminPostgresStatus struct {
	Status      string                     `json:"status"`
	Error       string                     `json:"error,omitempty"`
	Connection  adminPostgresConnection    `json:"connection"`
	Server      *adminPostgresServer       `json:"server,omitempty"`
	Database    *adminPostgresDatabase     `json:"database,omitempty"`
	Connections *store.PostgresConnections `json:"connections,omitempty"`
	Tables      []store.PostgresTableSize  `json:"tables,omitempty"`
	Timestamp   string                     `json:"timestamp"`
}

type adminPostgresSnapshot struct {
	adminPostgresStatus
	Statistics adminSystemStatistics `json:"statistics"`
}

func (s *Server) adminDSN() string {
	if s.databaseURL != "" {
		return s.databaseURL
	}
	if s.store != nil {
		return s.store.DSN()
	}
	return ""
}

func (s *Server) adminDatabaseName() string {
	parsed, err := url.Parse(s.adminDSN())
	if err != nil {
		return "unknown"
	}
	name := strings.TrimPrefix(parsed.Path, "/")
	if name == "" {
		return "unknown"
	}
	return name
}

func (s *Server) adminPostgresSnapshot(ctx context.Context) adminPostgresSnapshot {
	timestamp := store.ISOTimestamp()
	status := adminPostgresStatus{
		Status: "error",
		Connection: adminPostgresConnection{
			URL: maskConnectionString(s.adminDSN()),
		},
		Timestamp: timestamp,
	}
	if s.store == nil {
		status.Error = "database is not configured"
		return adminPostgresSnapshot{adminPostgresStatus: status}
	}
	snapshot, err := s.store.PostgresSnapshot(ctx)
	if err != nil {
		status.Error = err.Error()
		return adminPostgresSnapshot{adminPostgresStatus: status}
	}
	pool := s.store.PoolStats()
	status.Status = "connected"
	status.Connection.PoolStats = &adminPoolStats{
		TotalCount: pool.TotalCount, IdleCount: pool.IdleCount, WaitingCount: pool.WaitingCount,
	}
	status.Server = &adminPostgresServer{Version: snapshot.Version, ServerTime: snapshot.ServerTime}
	status.Database = &adminPostgresDatabase{
		Name: s.adminDatabaseName(), Size: snapshot.DBSize, SizeBytes: snapshot.DBSizeBytes,
		SchemaVersion: snapshot.SchemaVersion, SchemaAppliedAt: snapshot.SchemaAppliedAt,
	}
	status.Connections = snapshot.Connections
	store.SortTableSizes(snapshot.Tables)
	status.Tables = snapshot.Tables
	return adminPostgresSnapshot{
		adminPostgresStatus: status,
		Statistics: adminSystemStatistics{
			Items: snapshot.Items, Attachments: snapshot.Attachments,
		},
	}
}

func (s *Server) getAdminPostgresStatus(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.adminPostgresSnapshot(r.Context()).adminPostgresStatus)
}

type adminR2Endpoint struct {
	URL    string `json:"url"`
	Port   int    `json:"port"`
	UseSSL bool   `json:"useSSL"`
	Region string `json:"region"`
}

type adminR2Bucket struct {
	Name   string `json:"name"`
	Exists bool   `json:"exists"`
}

type adminFilesystemStatus struct {
	Status      string `json:"status"`
	StorageType string `json:"storageType"`
	LocalPath   string `json:"localPath"`
	Message     string `json:"message"`
}

type r2CredsView struct {
	AccessKey    string `json:"accessKey"`
	SecretKeySet bool   `json:"secretKeySet"`
}

type adminR2Status struct {
	Status      string           `json:"status"`
	StorageType string           `json:"storageType"`
	Error       string           `json:"error,omitempty"`
	ErrorCode   string           `json:"errorCode,omitempty"`
	Endpoint    *adminR2Endpoint `json:"endpoint,omitempty"`
	Bucket      *adminR2Bucket   `json:"bucket,omitempty"`
	Credentials *r2CredsView     `json:"credentials,omitempty"`
	Timestamp   string           `json:"timestamp"`
}

func (s *Server) adminStorageKind() string {
	if s.storageAdmin.Type != "" {
		return strings.ToLower(s.storageAdmin.Type)
	}
	if s.objects != nil {
		return s.objects.Kind()
	}
	return "filesystem"
}

func (s *Server) adminR2Status(ctx context.Context) any {
	kind := s.adminStorageKind()
	if kind != "s3" && kind != "minio" && kind != "s3-overlay" {
		return adminFilesystemStatus{
			Status: "not_configured", StorageType: "filesystem",
			LocalPath: s.storageAdmin.Root, Message: "Using local filesystem storage",
		}
	}
	status := adminR2Status{
		Status: "error", StorageType: "s3",
		Endpoint: &adminR2Endpoint{
			URL:    s.storageAdmin.Endpoint,
			Port:   adminEndpointPort(s.storageAdmin.Endpoint, s.storageAdmin.Port, s.storageAdmin.UseSSL),
			UseSSL: s.storageAdmin.UseSSL, Region: s.storageAdmin.Region,
		},
		Timestamp: store.ISOTimestamp(),
	}
	if s.objects == nil {
		status.Error = "object storage is not configured"
		return status
	}
	exists, err := s.objects.BucketExists(ctx)
	if err != nil {
		status.Error = err.Error()
		return status
	}
	status.Status = "connected"
	if !exists {
		status.Status = "bucket_not_found"
	}
	status.Bucket = &adminR2Bucket{Name: s.storageAdmin.Bucket, Exists: exists}
	var credentials r2CredsView
	credentials.AccessKey = maskCredential(s.storageAdmin.AccessKey)
	credentials.SecretKeySet = s.storageAdmin.SecretKey != ""
	status.Credentials = &credentials
	return status
}

func (s *Server) getAdminR2Status(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.adminR2Status(r.Context()))
}

type adminRuntimeConfig struct {
	NodeVersion string         `json:"nodeVersion"`
	Platform    string         `json:"platform"`
	Uptime      float64        `json:"uptime"`
	Memory      map[string]any `json:"memory"`
}

type adminSystemStatus struct {
	Postgres   adminPostgresStatus   `json:"postgres"`
	R2         any                   `json:"r2"`
	Statistics adminSystemStatistics `json:"statistics"`
	Config     adminRuntimeConfig    `json:"config"`
	Timestamp  string                `json:"timestamp"`
}

func (s *Server) getAdminSystemStatus(w http.ResponseWriter, r *http.Request) {
	snapshot := s.adminPostgresSnapshot(r.Context())
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	timestamp := store.ISOTimestamp()
	writeJSON(w, http.StatusOK, adminSystemStatus{
		Postgres:   snapshot.adminPostgresStatus,
		R2:         s.adminR2Status(r.Context()),
		Statistics: snapshot.Statistics,
		Config: adminRuntimeConfig{
			NodeVersion: runtime.Version(),
			Platform:    runtime.GOOS + "-" + runtime.GOARCH,
			Uptime:      time.Since(s.startedAt).Seconds(),
			Memory: map[string]any{
				"rss": mem.Sys, "heapTotal": mem.HeapSys,
				"heapUsed": mem.HeapAlloc, "external": 0, "arrayBuffers": 0,
			},
		},
		Timestamp: timestamp,
	})
}
