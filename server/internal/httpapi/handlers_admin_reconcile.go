package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
)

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
		Timestamp: store.ISOTimestamp(),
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
	}{deleted, skipped, store.ISOTimestamp()})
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
