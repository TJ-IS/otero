package httpapi

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net"
	"net/http"
	"net/url"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/TJ-IS/otero-go/internal/auth"
	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
)

// AdminStorageConfig carries the non-secret storage settings the admin status
// page displays. The object store itself remains behind storage.Store.
type AdminStorageConfig struct {
	Type      string
	Root      string
	Endpoint  string
	Port      int
	UseSSL    bool
	Region    string
	Bucket    string
	AccessKey string
	SecretKey string
}

func (s *Server) registerAdminRoutes(r chi.Router) {
	r.Route("/api/admin", func(r chi.Router) {
		r.Use(s.requireEditorMiddleware)
		r.Get("/duplicates", s.getAdminDuplicates)
		r.Post("/duplicates/check", s.postAdminDuplicateCheck)
		r.Get("/status/postgres", s.getAdminPostgresStatus)
		r.Get("/status/r2", s.getAdminR2Status)
		r.Get("/status", s.getAdminSystemStatus)
		r.Get("/trash", s.getAdminTrash)
		r.Delete("/trash", s.deleteAdminTrash)
		r.Get("/reconcile", s.getAdminReconcile)
		r.Post("/reconcile/delete", s.postAdminReconcileDelete)
		r.Get("/accounts", s.getAdminAccounts)
		r.Patch("/accounts/{address}", s.patchAdminAccount)
		r.Get("/logs", s.getAdminLogs)
		r.Get("/health", s.getAdminHealth)
	})
}

func (s *Server) requireEditorMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		info := authFrom(r.Context())
		if info == nil {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		if !info.CanEdit {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "not an editor"})
			return
		}
		next.ServeHTTP(w, r)
	})
}

func adminLimit(raw string, fallback int) int {
	value, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || value <= 0 {
		return fallback
	}
	return value
}

func adminPage(raw string, fallback int) int {
	value, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || value <= 0 {
		return fallback
	}
	return value
}

func (s *Server) getAdminDuplicates(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	doi := strings.TrimSpace(query.Get("doi"))
	title := strings.TrimSpace(query.Get("title"))
	author := strings.TrimSpace(query.Get("author"))
	if doi == "" && title == "" && author == "" {
		result, err := s.store.GetAllDuplicates(r.Context())
		if err != nil {
			s.writeInternal(w, err)
			return
		}
		writeJSON(w, http.StatusOK, result)
		return
	}
	result, err := s.store.CheckDuplicates(
		r.Context(), doi, title, author, adminLimit(query.Get("limit"), 50))
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) postAdminDuplicateCheck(w http.ResponseWriter, r *http.Request) {
	var body struct {
		DOI     string `json:"doi"`
		Title   string `json:"title"`
		Authors []struct {
			LastName string `json:"lastName"`
		} `json:"authors"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid body"})
		return
	}
	author := ""
	if len(body.Authors) > 0 {
		author = body.Authors[0].LastName
	}
	matches, err := s.store.CheckDuplicates(r.Context(), body.DOI, body.Title, author, 10)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	byDOILen := adminSliceLen(matches.ByDOI)
	exactLen := 0
	if search, ok := matches.ByTitle.(store.DuplicateTitleSearch); ok {
		exactLen = len(search.Exact)
	}
	isDuplicate := byDOILen > 0 || exactLen > 0
	confidence := "low"
	if byDOILen > 0 {
		confidence = "high"
	} else if exactLen > 0 {
		confidence = "medium"
	}
	writeJSON(w, http.StatusOK, struct {
		IsDuplicate bool                        `json:"isDuplicate"`
		Confidence  string                      `json:"confidence"`
		Matches     store.DuplicateSearchResult `json:"matches"`
	}{isDuplicate, confidence, matches})
}

func adminSliceLen(value any) int {
	switch typed := value.(type) {
	case []store.DuplicateItem:
		return len(typed)
	case []store.DuplicateDOISummary:
		return len(typed)
	case []store.DuplicateTitleSummary:
		return len(typed)
	case []store.DuplicateAuthor:
		return len(typed)
	default:
		return 0
	}
}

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
	timestamp := store.NodeTimestamp()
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
		Timestamp: store.NodeTimestamp(),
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
	timestamp := store.NodeTimestamp()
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

func (s *Server) getAdminTrash(w http.ResponseWriter, r *http.Request) {
	page := adminPage(r.URL.Query().Get("page"), 1)
	pageSize := adminPage(r.URL.Query().Get("pageSize"), 50)
	if pageSize > 100 {
		pageSize = 100
	}
	result, err := s.store.GetTrash(r.Context(), page, pageSize)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) deleteAdminTrash(w http.ResponseWriter, r *http.Request) {
	result, err := s.store.EmptyTrash(r.Context())
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

type adminReconcileListItem struct {
	Key     *string `json:"key"`
	Path    string  `json:"path"`
	Deleted bool    `json:"deleted"`
	Type    string  `json:"type"`
}

type adminReconcileOrphan struct {
	Name          string  `json:"name"`
	Size          int64   `json:"size"`
	SizeFormatted string  `json:"sizeFormatted"`
	Type          string  `json:"type"`
	Key           *string `json:"key"`
}

type adminReconcileSummary struct {
	DBReferences         int    `json:"dbReferences"`
	DBExactObjects       int    `json:"dbExactObjects"`
	DBPrefixes           int    `json:"dbPrefixes"`
	R2Objects            int    `json:"r2Objects"`
	MissingInR2          int    `json:"missingInR2"`
	OrphanInR2           int    `json:"orphanInR2"`
	OrphanBytes          int64  `json:"orphanBytes"`
	OrphanBytesFormatted string `json:"orphanBytesFormatted"`
}

type adminReconcileResult struct {
	Status      string                   `json:"status"`
	StorageType string                   `json:"storageType"`
	Bucket      string                   `json:"bucket"`
	Summary     adminReconcileSummary    `json:"summary"`
	MissingInR2 []adminReconcileListItem `json:"missingInR2"`
	OrphanInR2  []adminReconcileOrphan   `json:"orphanInR2"`
	ListCap     int                      `json:"listCap"`
	Truncated   struct {
		MissingInR2 bool `json:"missingInR2"`
		OrphanInR2  bool `json:"orphanInR2"`
	} `json:"truncated"`
	Cached     bool   `json:"cached"`
	DurationMS int64  `json:"durationMs"`
	Timestamp  string `json:"timestamp"`
}

type adminReconcileNotApplicable struct {
	Status      string `json:"status"`
	StorageType string `json:"storageType"`
	Message     string `json:"message"`
}

const adminReconcileListCap = 1000

const adminReconcileCacheTTL = 5 * time.Minute

type adminReconcileCacheEntry struct {
	result  adminReconcileResult
	savedAt time.Time
}

type adminReconcileCall struct {
	done   chan struct{}
	result any
	err    error
}

func (s *Server) adminReconcile(ctx context.Context, force bool) (any, error) {
	kind := s.adminStorageKind()
	if kind != "s3" && kind != "minio" && kind != "s3-overlay" {
		return adminReconcileNotApplicable{
			Status: "not_applicable", StorageType: "filesystem",
			Message: "当前为本地文件系统存储，无需与 R2 对账。",
		}, nil
	}

	s.reconcileMu.Lock()
	if !force && s.reconcileCache != nil &&
		time.Since(s.reconcileCache.savedAt) < adminReconcileCacheTTL {
		result := s.reconcileCache.result
		result.Cached = true
		s.reconcileMu.Unlock()
		return result, nil
	}
	if call := s.reconcileInFlight; call != nil {
		s.reconcileMu.Unlock()
		select {
		case <-call.done:
			return call.result, call.err
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	call := &adminReconcileCall{done: make(chan struct{})}
	s.reconcileInFlight = call
	s.reconcileMu.Unlock()

	perform := s.performAdminReconcile
	if s.adminReconcileRunner != nil {
		perform = s.adminReconcileRunner
	}
	result, err := perform(context.WithoutCancel(ctx))

	s.reconcileMu.Lock()
	call.result, call.err = result, err
	if err == nil {
		if typed, ok := result.(adminReconcileResult); ok {
			s.reconcileCache = &adminReconcileCacheEntry{result: typed, savedAt: time.Now()}
		}
	}
	s.reconcileInFlight = nil
	close(call.done)
	s.reconcileMu.Unlock()
	return result, err
}

func (s *Server) performAdminReconcile(ctx context.Context) (any, error) {
	started := time.Now()
	objects, err := s.objects.ListInfo(ctx, "")
	if err != nil {
		return nil, err
	}
	exact, prefixes, err := s.store.StorageReferences(ctx)
	if err != nil {
		return nil, err
	}
	objectNames := make(map[string]storage.ObjectInfo, len(objects))
	for _, object := range objects {
		objectNames[object.Name] = object
	}

	missing := []adminReconcileListItem{}
	missingTotal := 0
	missingPaths := make([]string, 0, len(exact))
	for path := range exact {
		missingPaths = append(missingPaths, path)
	}
	sort.Strings(missingPaths)
	for _, path := range missingPaths {
		if _, ok := objectNames[path]; ok {
			continue
		}
		meta := exact[path]
		missingTotal++
		if len(missing) < adminReconcileListCap {
			key := meta.Key
			missing = append(missing, adminReconcileListItem{
				Key: &key, Path: path, Deleted: meta.Deleted, Type: meta.Type,
			})
		}
	}

	orphans := []adminReconcileOrphan{}
	orphanTotal := 0
	orphanBytes := int64(0)
	presentPrefixes := map[string]bool{}
	sort.Slice(objects, func(i, j int) bool { return objects[i].Name < objects[j].Name })
	for _, object := range objects {
		referenced, objectType, key, matchedPrefix := classifyStorageObject(object.Name, exact, prefixes)
		if matchedPrefix != "" {
			presentPrefixes[matchedPrefix] = true
		}
		if referenced {
			continue
		}
		orphanTotal++
		orphanBytes += object.Size
		if len(orphans) < adminReconcileListCap {
			orphans = append(orphans, adminReconcileOrphan{
				Name: object.Name, Size: object.Size, SizeFormatted: formatBytes(object.Size),
				Type: objectType, Key: key,
			})
		}
	}

	prefixNames := make([]string, 0, len(prefixes))
	for prefix := range prefixes {
		prefixNames = append(prefixNames, prefix)
	}
	sort.Strings(prefixNames)
	for _, prefix := range prefixNames {
		if presentPrefixes[prefix] {
			continue
		}
		meta := prefixes[prefix]
		missingTotal++
		if len(missing) < adminReconcileListCap {
			key := meta.Key
			missing = append(missing, adminReconcileListItem{
				Key: &key, Path: prefix, Deleted: meta.Deleted, Type: "fulltext-directory",
			})
		}
	}

	result := adminReconcileResult{
		Status: "ok", StorageType: "s3", Bucket: s.storageAdmin.Bucket,
		Summary: adminReconcileSummary{
			DBReferences: len(exact) + len(prefixes), DBExactObjects: len(exact),
			DBPrefixes: len(prefixes), R2Objects: len(objects), MissingInR2: missingTotal,
			OrphanInR2: orphanTotal, OrphanBytes: orphanBytes,
			OrphanBytesFormatted: formatBytes(orphanBytes),
		},
		MissingInR2: missing, OrphanInR2: orphans, ListCap: adminReconcileListCap,
		Cached: false, DurationMS: time.Since(started).Milliseconds(),
		Timestamp: store.NodeTimestamp(),
	}
	result.Truncated.MissingInR2 = missingTotal > len(missing)
	result.Truncated.OrphanInR2 = orphanTotal > len(orphans)
	return result, nil
}

func classifyStorageObject(
	name string,
	exact map[string]store.StorageReference,
	prefixes map[string]store.StorageReference,
) (bool, string, *string, string) {
	if meta, ok := exact[name]; ok {
		key := meta.Key
		return true, meta.Type, &key, findReferencedPrefix(name, prefixes)
	}
	if prefix := findReferencedPrefix(name, prefixes); prefix != "" {
		key := prefixes[prefix].Key
		return true, "fulltext", &key, prefix
	}
	parts := strings.Split(name, "/")
	if len(parts) >= 3 && parts[2] == "fulltext" {
		key := parts[1]
		return false, "fulltext", &key, ""
	}
	return false, "unknown", nil, ""
}

func findReferencedPrefix(name string, prefixes map[string]store.StorageReference) string {
	for index := 0; index < len(name); index++ {
		if name[index] != '/' {
			continue
		}
		prefix := name[:index+1]
		if _, ok := prefixes[prefix]; ok {
			return prefix
		}
	}
	return ""
}

func (s *Server) getAdminReconcile(w http.ResponseWriter, r *http.Request) {
	force := r.URL.Query().Get("force") == "true" || r.URL.Query().Get("force") == "1"
	result, err := s.adminReconcile(r.Context(), force)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) postAdminReconcileDelete(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Names []any `json:"names"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid body"})
		return
	}
	if len(body.Names) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "names must be a non-empty array"})
		return
	}
	unique := make([]string, 0, len(body.Names))
	seen := map[string]bool{}
	for _, raw := range body.Names {
		name, ok := raw.(string)
		if !ok {
			continue
		}
		if !seen[name] {
			seen[name] = true
			unique = append(unique, name)
		}
	}
	if len(unique) > adminReconcileListCap {
		writeJSON(w, http.StatusBadRequest, map[string]string{
			"error": fmt.Sprintf("cannot delete more than %d objects at once", adminReconcileListCap),
		})
		return
	}
	kind := s.adminStorageKind()
	if kind != "s3" && kind != "minio" && kind != "s3-overlay" {
		writeJSON(w, http.StatusInternalServerError, map[string]string{
			"error": "storage reconciliation delete is only available in S3/R2 mode",
		})
		return
	}
	exact, prefixes, err := s.store.StorageReferences(r.Context())
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	deleted := []string{}
	skipped := []map[string]string{}
	for _, name := range unique {
		if name == "" {
			skipped = append(skipped, map[string]string{"name": name, "reason": "invalid name"})
			continue
		}
		referenced, objectType, key, _ := classifyStorageObject(name, exact, prefixes)
		if referenced && key != nil {
			skipped = append(skipped, map[string]string{
				"name": name, "reason": fmt.Sprintf("referenced by %s (%s)", objectType, *key),
			})
			continue
		}
		if err := s.objects.Delete(r.Context(), name); err != nil {
			skipped = append(skipped, map[string]string{"name": name, "reason": err.Error()})
			continue
		}
		deleted = append(deleted, name)
	}
	s.removeCachedReconcileObjects(deleted)
	writeJSON(w, http.StatusOK, struct {
		Deleted   []string            `json:"deleted"`
		Skipped   []map[string]string `json:"skipped"`
		Timestamp string              `json:"timestamp"`
	}{deleted, skipped, store.NodeTimestamp()})
}

func (s *Server) removeCachedReconcileObjects(names []string) {
	if len(names) == 0 {
		return
	}
	deleted := make(map[string]bool, len(names))
	for _, name := range names {
		deleted[name] = true
	}
	s.reconcileMu.Lock()
	defer s.reconcileMu.Unlock()
	if s.reconcileCache == nil {
		return
	}
	result := s.reconcileCache.result
	orphans := make([]adminReconcileOrphan, 0, len(result.OrphanInR2))
	removedBytes := int64(0)
	for _, object := range result.OrphanInR2 {
		if deleted[object.Name] {
			removedBytes += object.Size
			continue
		}
		orphans = append(orphans, object)
	}
	result.OrphanInR2 = orphans
	result.Summary.R2Objects = max(0, result.Summary.R2Objects-len(names))
	result.Summary.OrphanInR2 = max(0, result.Summary.OrphanInR2-len(names))
	result.Summary.OrphanBytes = max(int64(0), result.Summary.OrphanBytes-removedBytes)
	result.Summary.OrphanBytesFormatted = formatBytes(result.Summary.OrphanBytes)
	result.Truncated.OrphanInR2 = result.Summary.OrphanInR2 > len(orphans)
	s.reconcileCache.result = result
	s.reconcileCache.savedAt = time.Now()
}

func (s *Server) getAdminAccounts(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	page := adminPage(query.Get("page"), 1)
	pageSize := adminPage(query.Get("pageSize"), 50)
	accounts, total, err := s.store.ListAccounts(r.Context(), page, pageSize, query.Get("q"))
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	for i := range accounts {
		accounts[i].Bootstrap = store.IsBootstrapAddress(s.editorWhitelist, accounts[i].Address)
		accounts[i].CanEdit = accounts[i].Role == "admin"
	}
	bootstrap := []string{}
	for _, address := range s.editorWhitelist {
		if normalized, err := auth.NormalizeAddress(address); err == nil {
			bootstrap = append(bootstrap, normalized)
		}
	}
	writeJSON(w, http.StatusOK, struct {
		Accounts           []store.Account `json:"accounts"`
		Total              int             `json:"total"`
		Page               int             `json:"page"`
		PageSize           int             `json:"pageSize"`
		BootstrapAddresses []string        `json:"bootstrapAddresses"`
	}{accounts, total, page, min(pageSize, 100), bootstrap})
}

func (s *Server) patchAdminAccount(w http.ResponseWriter, r *http.Request) {
	address, err := auth.NormalizeAddress(chiURLParam(r, "address"))
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "account not found"})
		return
	}
	var body struct {
		Role string `json:"role"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid body"})
		return
	}
	before, err := s.store.AccountByAddress(r.Context(), address)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	bootstrap := store.IsBootstrapAddress(s.editorWhitelist, address)
	account, err := s.store.SetAccountRole(r.Context(), address, body.Role, bootstrap)
	switch {
	case errors.Is(err, store.ErrInvalidRole):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	case errors.Is(err, store.ErrBootstrapAdminDemotion):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	case errors.Is(err, store.ErrLastAdmin):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	case err != nil:
		s.writeInternal(w, err)
		return
	case account == nil:
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "account not found"})
		return
	}
	account.Bootstrap = bootstrap
	if before != nil && before.Role != account.Role {
		info := authFrom(r.Context())
		entry := store.ActivityInput{
			Method: "PATCH", Path: r.URL.EscapedPath(), StatusCode: http.StatusOK,
			Action: "admin.role",
			Meta: map[string]any{
				"target": account.Address, "from": before.Role, "to": account.Role,
			},
		}
		if info != nil {
			entry.AccountID = info.AccountID
			entry.Address = info.Address
		}
		if err := s.store.RecordActivity(r.Context(), entry); err != nil {
			s.log.Warn("record admin role activity", "err", err)
		}
	}
	writeJSON(w, http.StatusOK, struct {
		Account *store.Account `json:"account"`
	}{account})
}

func (s *Server) getAdminLogs(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	page := adminPage(query.Get("page"), 1)
	pageSize := adminPage(query.Get("pageSize"), 50)
	logs, total, err := s.store.ListActivityLogs(r.Context(), struct {
		Page, PageSize                  int
		Address, Action, Path, From, To string
	}{
		Page: page, PageSize: pageSize,
		Address: query.Get("address"), Action: query.Get("action"), Path: query.Get("path"),
		From: query.Get("from"), To: query.Get("to"),
	})
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Logs     []store.ActivityLog `json:"logs"`
		Total    int                 `json:"total"`
		Page     int                 `json:"page"`
		PageSize int                 `json:"pageSize"`
	}{logs, total, page, min(pageSize, 100)})
}

func (s *Server) getAdminHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, struct {
		OK        bool     `json:"ok"`
		Features  []string `json:"features"`
		Timestamp string   `json:"timestamp"`
	}{
		OK: true,
		Features: []string{
			"duplicate-detection", "postgres-status", "r2-status",
			"system-monitoring", "trash-management", "storage-reconciliation",
			"accounts", "activity-logs",
		},
		Timestamp: store.NodeTimestamp(),
	})
}

func maskConnectionString(connectionString string) string {
	if connectionString == "" {
		return "[not configured]"
	}
	parsed, err := url.Parse(connectionString)
	if err != nil {
		return "[invalid connection string]"
	}
	if parsed.User != nil {
		if password, ok := parsed.User.Password(); ok && password != "" {
			parsed.User = url.UserPassword(parsed.User.Username(), "****")
		}
	}
	return strings.ReplaceAll(strings.ReplaceAll(parsed.String(), "%2A%2A%2A%2A", "****"), "%2a%2a%2a%2a", "****")
}

func maskCredential(credential string) string {
	if credential == "" {
		return "[not set]"
	}
	if len(credential) <= 8 {
		return "****"
	}
	return credential[:4] + "****" + credential[len(credential)-4:]
}

func formatBytes(bytes int64) string {
	if bytes == 0 {
		return "0 Bytes"
	}
	sizes := []string{"Bytes", "KB", "MB", "GB", "TB"}
	value := float64(bytes)
	index := int(math.Floor(math.Log(value) / math.Log(1024)))
	if index < 0 {
		index = 0
	}
	if index >= len(sizes) {
		index = len(sizes) - 1
	}
	scaled := math.Round((value/math.Pow(1024, float64(index)))*100) / 100
	return strconv.FormatFloat(scaled, 'f', -1, 64) + " " + sizes[index]
}

// adminEndpointPort returns the port for the status page when the endpoint does
// not include one.
func adminEndpointPort(endpoint string, configured int, useSSL bool) int {
	if configured > 0 {
		return configured
	}
	if _, port, err := net.SplitHostPort(endpoint); err == nil {
		if parsed, err := strconv.Atoi(port); err == nil {
			return parsed
		}
	}
	return 9000
}
