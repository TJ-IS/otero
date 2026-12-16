package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"math"
	"net"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/TJ-IS/otero-go/internal/merkle"
	"github.com/TJ-IS/otero-go/internal/store"
)

// registerWorkbenchRoutes installs the native legacy/workbench API.
func (s *Server) registerWorkbenchRoutes(r chi.Router) {
	r.Route("/api/items", func(r chi.Router) {
		r.Get("/", s.getInternalItems)
		r.Post("/", s.createInternalItem)
		r.Get("/export", s.exportInternalItems)
		r.Get("/keys", s.getInternalItemKeys)
		r.Get("/{key}/export", s.exportInternalItem)
		r.Post("/{key}/crossref", s.postItemCrossref)
		r.Post("/{key}/extract", s.postItemExtract)
		r.Post("/{key}/extract/apply", s.postItemExtractApply)
		r.Post("/{key}/calibrate", s.postItemCalibrate)
		r.Post("/{key}/chat", s.postItemChat)
		r.Get("/{key}/attachments", s.getInternalItemAttachments)
		r.Get("/{key}/pdf-url", s.getInternalItemPDFURL)
		r.Get("/{key}/fulltext", s.getInternalFullText)
		r.Get("/{key}/fulltext/structure", s.getInternalFullTextStructure)
		r.Post("/{key}/fulltext/parse", s.parseInternalFullText)
		r.Delete("/{key}/fulltext", s.deleteInternalFullText)
		r.Get("/{key}", s.getInternalItem)
		r.Patch("/{key}", s.updateInternalItem)
		r.Delete("/{key}", s.deleteInternalItem)
	})

	r.Route("/api/collections", func(r chi.Router) {
		r.Get("/", s.listCollections)
		r.Post("/", s.createCollection)
		r.Get("/{key}", s.getCollection)
		r.Delete("/{key}", s.deleteCollection)
		r.Post("/{key}/items", s.addCollectionItem)
	})

	r.Post("/api/extract/batch", s.postExtractBatch)
	r.Post("/api/import/pdf", s.postImportPDF)

	r.Route("/api/stats", func(r chi.Router) {
		r.Get("/overview", s.getInternalStatsOverview)
		r.Get("/doi-coverage", s.getDoiCoverage)
		r.Get("/doi-coverage/breakdown", s.getDoiCoverage)
		r.Get("/doi-coverage/missing", s.getDoiCoverage)
		r.Get("/item-types", s.getInternalStatsItemTypes)
		r.Get("/years", s.getPublicationYears)
		r.Get("/journals", s.getStatsJournals)
		r.Get("/fulltext", s.getStatsFullText)
		r.Get("/ingestion", s.getStatsIngestion)
	})

	r.Route("/api/authors", func(r chi.Router) {
		r.Get("/graph", s.getAuthorGraph)
		r.Get("/analytics", s.getAuthorAnalytics)
		r.Get("/{id}", s.getInternalAuthor)
	})

	r.Route("/api/merkle", func(r chi.Router) {
		r.Get("/root", s.getMerkleRoot)
		r.Get("/exists", s.getMerkleExists)
		r.Post("/verify", s.verifyMerkleProof)
		r.Post("/rebuild", s.rebuildMerkle)
	})

	r.Route("/api/fulltext", func(r chi.Router) {
		r.Get("/pending", s.getFullTextPending)
		r.Post("/parse-batch", s.enqueueFullTextBatch)
		r.Post("/retry-failed", s.retryFailedFullText)
	})

	r.Post("/api/activity/client", s.postClientActivity)
}

func decodeItemMutation(r *http.Request) (store.ItemMutation, map[string]json.RawMessage, error) {
	var raw map[string]json.RawMessage
	if err := json.NewDecoder(r.Body).Decode(&raw); err != nil {
		return store.ItemMutation{}, nil, err
	}
	var body struct {
		ItemType string               `json:"itemType"`
		Fields   *store.OrderedObject `json:"fields"`
	}
	if rawValue, ok := raw["itemType"]; ok {
		if err := json.Unmarshal(rawValue, &body.ItemType); err != nil {
			return store.ItemMutation{}, raw, err
		}
	}
	if rawValue, ok := raw["fields"]; ok && string(rawValue) != "null" {
		body.Fields = store.NewOrderedObject()
		if err := json.Unmarshal(rawValue, body.Fields); err != nil {
			return store.ItemMutation{}, raw, err
		}
	}
	var creators []store.CreatorInput
	if rawValue, ok := raw["creators"]; ok && string(rawValue) != "null" {
		if err := json.Unmarshal(rawValue, &creators); err != nil {
			return store.ItemMutation{}, raw, err
		}
		if creators == nil {
			creators = []store.CreatorInput{}
		}
	}
	return store.ItemMutation{ItemType: body.ItemType, Fields: body.Fields, Creators: creators}, raw, nil
}

func (s *Server) getInternalItem(w http.ResponseWriter, r *http.Request) {
	item, err := s.store.GetInternalItemByKey(r.Context(), chiURLParam(r, "key"))
	if err != nil {
		s.writeItemError(w, err, "not found")
		return
	}
	info := authFrom(r.Context())
	if !store.InternalItemVisible(r.Context(), item, info != nil && info.CanEdit) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}
	if err := s.store.LoadItemResources(r.Context(), item); err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, item)
}

func (s *Server) createInternalItem(w http.ResponseWriter, r *http.Request) {
	in, _, err := decodeItemMutation(r)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid body"})
		return
	}
	if in.ItemType == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "itemType required"})
		return
	}
	item, err := s.store.CreateItem(r.Context(), in)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	s.trees.Clear()
	writeJSON(w, http.StatusCreated, item)
}

func (s *Server) updateInternalItem(w http.ResponseWriter, r *http.Request) {
	in, raw, err := decodeItemMutation(r)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid body"})
		return
	}
	// An absent creators property must leave creators untouched; an explicit
	// empty array clears them.
	if _, ok := raw["creators"]; !ok {
		in.Creators = nil
	}
	if _, ok := raw["fields"]; !ok {
		in.Fields = nil
	}
	item, err := s.store.UpdateItem(r.Context(), chiURLParam(r, "key"), in)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
			return
		}
		s.writeInternal(w, err)
		return
	}
	s.trees.Clear()
	writeJSON(w, http.StatusOK, item)
}

func permanentFlag(r *http.Request) bool {
	v := r.URL.Query().Get("permanent")
	return v == "true" || v == "1"
}

func (s *Server) deleteInternalItem(w http.ResponseWriter, r *http.Request) {
	permanent := permanentFlag(r)
	if err := s.store.DeleteItem(r.Context(), chiURLParam(r, "key"), permanent); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
			return
		}
		s.writeInternal(w, err)
		return
	}
	s.trees.Clear()
	writeJSON(w, http.StatusOK, struct {
		Deleted   bool `json:"deleted"`
		Permanent bool `json:"permanent"`
	}{true, permanent})
}

func (s *Server) getInternalItemAttachments(w http.ResponseWriter, r *http.Request) {
	item, err := s.store.GetInternalItemByKey(r.Context(), chiURLParam(r, "key"))
	if err != nil {
		s.writeItemError(w, err, "not found")
		return
	}
	info := authFrom(r.Context())
	if !store.InternalItemVisible(r.Context(), item, info != nil && info.CanEdit) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}
	attachments, err := s.store.ListAttachmentsByParent(r.Context(), item.ID)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	if info == nil || info.Address == "" {
		visible := attachments[:0]
		for _, attachment := range attachments {
			if (attachment.ContentType != nil && strings.Contains(strings.ToLower(*attachment.ContentType), "pdf")) ||
				(attachment.Path != nil && strings.HasSuffix(strings.ToLower(*attachment.Path), ".pdf")) {
				continue
			}
			visible = append(visible, attachment)
		}
		attachments = visible
	}
	if attachments == nil {
		attachments = []store.AttachmentJSON{}
	}
	writeJSON(w, http.StatusOK, struct {
		Attachments []store.AttachmentJSON `json:"attachments"`
	}{attachments})
}

func (s *Server) getInternalItemPDFURL(w http.ResponseWriter, r *http.Request) {
	info := authFrom(r.Context())
	if info == nil || info.Address == "" {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}
	item, err := s.store.GetInternalItemByKey(r.Context(), chiURLParam(r, "key"))
	if err != nil {
		s.writeItemError(w, err, "not found")
		return
	}
	if !store.InternalItemVisible(r.Context(), item, info.CanEdit) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}

	attachmentKey, _, err := s.store.FindPDF(r.Context(), item.ID, r.URL.Query().Get("attachment"))
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	if attachmentKey == "" {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "pdf not available"})
		return
	}
	signed := s.pdfSigner.Sign(attachmentKey)
	result := struct {
		ItemKey       string `json:"itemKey"`
		AttachmentKey string `json:"attachmentKey"`
		URL           string `json:"url"`
		ExpiresAt     string `json:"expiresAt"`
		TTLSec        int64  `json:"ttlSec"`
	}{item.Key, attachmentKey, signed.URL, signed.ExpiresAt, signed.TTLSec}
	writeJSON(w, http.StatusOK, struct {
		ItemKey       string `json:"itemKey"`
		AttachmentKey string `json:"attachmentKey"`
		URL           string `json:"url"`
		ExpiresAt     string `json:"expiresAt"`
		TTLSec        int64  `json:"ttlSec"`
		AbsoluteURL   string `json:"absoluteUrl"`
	}{result.ItemKey, result.AttachmentKey, result.URL, result.ExpiresAt, result.TTLSec,
		requestBaseURL(r) + result.URL})
}

func (s *Server) exportInternalItem(w http.ResponseWriter, r *http.Request) {
	item, err := s.store.GetInternalItemByKey(r.Context(), chiURLParam(r, "key"))
	if err != nil {
		s.writeItemError(w, err, "not found")
		return
	}
	info := authFrom(r.Context())
	if !store.InternalItemVisible(r.Context(), item, info != nil && info.CanEdit) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}
	format := r.URL.Query().Get("format")
	body := store.ToBibtex(*item)
	if format == "ris" {
		body = store.ToRis(*item)
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	_, _ = w.Write([]byte(body))
}

func (s *Server) getInternalItemKeys(w http.ResponseWriter, r *http.Request) {
	info := authFrom(r.Context())
	isEditor := info != nil && info.CanEdit
	f := internalFilters(r)
	if f.Journal == store.UnfiledName && !isEditor {
		writeJSON(w, http.StatusOK, struct {
			Keys []string `json:"keys"`
		}{[]string{}})
		return
	}
	keys, err := s.store.ListInternalItemKeys(r.Context(), store.ListItemsOptions{
		Filters: f,
		Search:  f.Q,

		RequireDOIForArticles: !isEditor,
		IncludeDeleted:        isEditor && isTrueFlag(r.URL.Query().Get("includeDeleted")),
		TopLevelOnly:          true,
		Collection:            r.URL.Query().Get("collection"),
	})
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	if keys == nil {
		keys = []string{}
	}
	writeJSON(w, http.StatusOK, struct {
		Keys []string `json:"keys"`
	}{keys})
}

func (s *Server) exportInternalItems(w http.ResponseWriter, r *http.Request) {
	info := authFrom(r.Context())
	isEditor := info != nil && info.CanEdit
	f := internalFilters(r)
	if f.Journal == store.UnfiledName && !isEditor {
		w.WriteHeader(http.StatusOK)
		return
	}
	opts := store.ListItemsOptions{
		Filters: store.Filters{
			Journal:  f.Journal,
			YearFrom: f.YearFrom,
			YearTo:   f.YearTo,
			Type:     f.Type,
			Page:     1,
			PageSize: 200,
			Q:        f.Q,
		},
		Search:                f.Q,
		Collection:            r.URL.Query().Get("collection"),
		RequireDOIForArticles: !isEditor,
		TopLevelOnly:          true,
		SortField:             "dateModified",
		SortDir:               "desc",
	}
	format := r.URL.Query().Get("format")
	ext := "bib"
	contentType := "application/x-bibtex"
	if format == "ris" {
		ext = "ris"
		contentType = "application/x-research-info-systems"
	}

	var parts []string
	for page := 1; ; page++ {
		opts.Filters.Page = page
		result, err := s.store.ListInternalItems(r.Context(), opts)
		if err != nil {
			s.writeInternal(w, err)
			return
		}
		if len(result.Items) == 0 {
			break
		}
		if format == "ris" {
			parts = append(parts, store.ToRisBatch(result.Items))
		} else {
			parts = append(parts, store.ToBibtexBatch(result.Items))
		}
		if page >= result.TotalPages {
			break
		}
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Disposition", `attachment; filename="otero-export.`+ext+`"`)
	_, _ = w.Write([]byte(strings.Join(parts, "\n\n")))
}

func (s *Server) listCollections(w http.ResponseWriter, r *http.Request) {
	collections, err := s.store.ListCollections(r.Context())
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Collections []store.CollectionJSON `json:"collections"`
	}{collections})
}

func (s *Server) getCollection(w http.ResponseWriter, r *http.Request) {
	collection, err := s.store.GetCollectionByKey(r.Context(), chiURLParam(r, "key"))
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	items, err := s.store.ListCollectionItems(r.Context(), collection.ID)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		ID                 int                    `json:"id"`
		Key                string                 `json:"key"`
		DateAdded          string                 `json:"dateAdded"`
		DateModified       string                 `json:"dateModified"`
		Version            int                    `json:"version"`
		Deleted            bool                   `json:"deleted"`
		Name               string                 `json:"name"`
		ParentCollectionID *int                   `json:"parentCollectionID"`
		Items              []store.CollectionItem `json:"items"`
	}{collection.ID, collection.Key, collection.DateAdded, collection.DateModified,
		collection.Version, collection.Deleted, collection.Name, collection.ParentCollectionID, items})
}

func (s *Server) createCollection(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name      string `json:"name"`
		ParentKey string `json:"parentKey"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid body"})
		return
	}
	if body.Name == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "name required"})
		return
	}
	collection, err := s.store.CreateCollection(r.Context(), body.Name, body.ParentKey)
	if err != nil {
		if strings.Contains(err.Error(), "parent collection not found") {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, collection)
}

func (s *Server) deleteCollection(w http.ResponseWriter, r *http.Request) {
	permanent := permanentFlag(r)
	err := s.store.DeleteCollection(r.Context(), chiURLParam(r, "key"), permanent)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	s.trees.Clear()
	writeJSON(w, http.StatusOK, struct {
		Deleted   bool `json:"deleted"`
		Permanent bool `json:"permanent"`
	}{true, permanent})
}

func (s *Server) addCollectionItem(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ItemKey string `json:"itemKey"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.ItemKey == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "itemKey required"})
		return
	}
	err := s.store.AddItemToCollection(r.Context(), chiURLParam(r, "key"), body.ItemKey)
	if err == nil {
		writeJSON(w, http.StatusOK, map[string]bool{"added": true})
		return
	}
	switch err.Error() {
	case "collection not found":
		writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
	case "item not found":
		writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
	default:
		s.writeInternal(w, err)
	}
}

// postClientActivity records an explicit page-view beacon.
func (s *Server) postClientActivity(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Path string `json:"path"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body)
	path := strings.TrimSpace(body.Path)
	if path == "" || len(path) > 500 || !strings.HasPrefix(path, "/") {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	info := authFrom(r.Context())
	accountID := 0
	address := ""
	if info != nil {
		accountID = info.AccountID
		address = info.Address
	}
	ip := r.Header.Get("X-Forwarded-For")
	if ip == "" {
		host, _, _ := net.SplitHostPort(r.RemoteAddr)
		ip = host
	} else {
		ip = strings.TrimSpace(strings.Split(ip, ",")[0])
	}
	_ = s.store.RecordActivity(r.Context(), store.ActivityInput{
		AccountID: accountID,
		Address:   address,
		IP:        ip,
		UserAgent: r.UserAgent(),
		Method:    "GET",
		Path:      path,
		Action:    "page.view",
		Meta:      map[string]any{"source": "client"},
	})
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) isEditor(r *http.Request) bool {
	info := authFrom(r.Context())
	return info != nil && info.CanEdit
}

func (s *Server) getPublicationYears(w http.ResponseWriter, r *http.Request) {
	years, err := s.store.GetPublicationYearHistogram(r.Context())
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, years)
}

func (s *Server) getStatsJournals(w http.ResponseWriter, r *http.Request) {
	journals, err := s.store.GetJournalBreakdown(r.Context())
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	if !s.isEditor(r) {
		filtered := journals[:0]
		for _, journal := range journals {
			if journal.Name != store.Unfiled {
				filtered = append(filtered, journal)
			}
		}
		journals = filtered
	}
	writeJSON(w, http.StatusOK, struct {
		Journals []store.JournalYears `json:"journals"`
	}{journals})
}

func (s *Server) getStatsFullText(w http.ResponseWriter, r *http.Request) {
	counts, err := s.store.GetFullTextStatusCounts(r.Context())
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Counts map[string]int `json:"counts"`
	}{counts})
}

func (s *Server) getStatsIngestion(w http.ResponseWriter, r *http.Request) {
	activity, err := s.store.GetIngestionActivity(r.Context())
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Activity []store.IngestionActivity `json:"activity"`
	}{activity})
}

func (s *Server) getDoiCoverage(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	scope := store.CurrentScope(r.Context())
	version := scope.TargetVersion()
	if version == "" {
		writeJSON(w, 200, map[string]bool{"configured": false})
		return
	}
	key := statsKey{query: version, edition: scope.Code + ":" + scope.Version, editor: scope.Editor, revision: s.store.StatsRevision()}
	entry := s.doiStats.get(r.Context(), key, 8, query.Get("refresh") == "1", func(time.Time) (*store.DoiReport, bool) {
		report, err := s.store.GetDoiReport(r.Context())
		if err != nil {
			s.writeInternal(w, err)
			return nil, false
		}
		return report, report.Cacheable()
	})
	if entry == nil || entry.value == nil {
		return
	}
	report := entry.value
	w.Header().Set("X-Stats-Generated-At", entry.generated.Format(time.RFC3339Nano))
	switch r.URL.Path {
	case "/api/stats/doi-coverage/breakdown":
		writeJSON(w, http.StatusOK, report.Breakdown)
	case "/api/stats/doi-coverage/missing":
		var offset, size int
		if query.Has("pageSize") {
			size = clampQueryInt(query.Get("pageSize"), 100, 1, 200)
			offset = (clampQueryInt(query.Get("page"), 1, 1, math.MaxInt32) - 1) * size
		}
		writeJSON(w, http.StatusOK, report.Missing(query.Get("journal"), query.Get("year"), query.Get("q"), offset, size))
	default:
		writeJSON(w, http.StatusOK, report.Coverage)
	}
}

func (s *Server) getInternalAuthor(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(chiURLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid author id"})
		return
	}
	if r.URL.Query().Has("page") || r.URL.Query().Has("pageSize") {
		filters := store.Filters{Page: clampQueryInt(r.URL.Query().Get("page"), 1, 1, math.MaxInt32), PageSize: clampQueryInt(r.URL.Query().Get("pageSize"), 20, 1, 100)}
		page, err := s.store.ListAuthorItems(r.Context(), id, filters)
		if errors.Is(err, store.ErrNotFound) {
			writeJSON(w, 404, map[string]string{"error": "author not found"})
			return
		}
		if err != nil {
			s.writeInternal(w, err)
			return
		}
		writeJSON(w, 200, page)
		return
	}
	detail, err := s.store.GetInternalAuthorDetail(r.Context(), id)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "author not found"})
		return
	}
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	items, err := s.store.AuthorRecords(r.Context(), detail.ItemIDs)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	sort.SliceStable(items, func(i, j int) bool {
		left, _ := items[i].Fields.Get("date")
		right, _ := items[j].Fields.Get("date")
		return strings.Compare(right, left) < 0
	})
	if !store.CurrentScope(r.Context()).Maintenance() && len(items) == 0 {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "author not found"})
		return
	}
	writeJSON(w, http.StatusOK, struct {
		ID    int              `json:"id"`
		Name  string           `json:"name"`
		Items []store.ItemJSON `json:"items"`
	}{detail.ID, detail.Name, items})
}

func clampQueryInt(raw string, def, minValue, maxValue int) int {
	n, err := strconv.Atoi(raw)
	if err != nil {
		n = def
	}
	if n < minValue {
		return minValue
	}
	if n > maxValue {
		return maxValue
	}
	return n
}

func (s *Server) getAuthorAnalytics(w http.ResponseWriter, r *http.Request) {
	topN := clampQueryInt(r.URL.Query().Get("topN"), 25, 5, 100)
	coreN := clampQueryInt(r.URL.Query().Get("coreN"), 5, 3, 20)
	analytics, err := s.store.GetAuthorAnalytics(r.Context(), topN, coreN)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, analytics)
}

func (s *Server) merkleDois(ctx context.Context) ([]string, error) {
	return s.store.AllItemDois(ctx)
}

func (s *Server) getMerkleRoot(w http.ResponseWriter, r *http.Request) {
	root, count, _, err := s.scopedTree(r).Snapshot(r.Context(), "", s.merkleDois)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Root      *string `json:"root"`
		LeafCount int     `json:"leafCount"`
	}{root, count})
}

func (s *Server) getMerkleExists(w http.ResponseWriter, r *http.Request) {
	doi := r.URL.Query().Get("doi")
	if doi == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "doi query parameter is required"})
		return
	}
	root, _, proof, err := s.scopedTree(r).Snapshot(r.Context(), doi, s.merkleDois)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		DOI    string        `json:"doi"`
		Exists bool          `json:"exists"`
		Proof  *merkle.Proof `json:"proof"`
		Root   *string       `json:"root"`
	}{doi, proof != nil, proof, root})
}

func (s *Server) verifyMerkleProof(w http.ResponseWriter, r *http.Request) {
	var body struct {
		DOI   string       `json:"doi"`
		Proof merkle.Proof `json:"proof"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.DOI == "" || body.Proof.Siblings == nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "doi and proof.siblings are required"})
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Valid bool `json:"valid"`
	}{merkle.Verify(body.DOI, body.Proof)})
}

func (s *Server) rebuildMerkle(w http.ResponseWriter, r *http.Request) {
	info := authFrom(r.Context())
	if info == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	if !info.CanEdit {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "not an editor"})
		return
	}
	if err := s.scopedTree(r).Rebuild(r.Context(), s.merkleDois); err != nil {
		s.writeInternal(w, err)
		return
	}
	root, err := s.scopedTree(r).Root(r.Context(), s.merkleDois)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Root *string `json:"root"`
	}{root})
}
