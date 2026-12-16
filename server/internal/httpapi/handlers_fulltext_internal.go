package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"math"
	"net/http"

	"github.com/TJ-IS/otero-go/internal/store"
)

func (s *Server) getFullTextPending(w http.ResponseWriter, r *http.Request) {
	filter := r.URL.Query().Get("filter")
	switch filter {
	case "all", "active", "done", "failed":
	default:
		filter = "all"
	}
	page := clampQueryInt(r.URL.Query().Get("page"), 1, 1, math.MaxInt32)
	pageSize := clampQueryInt(r.URL.Query().Get("pageSize"), 50, 1, 200)
	result, err := s.store.ListFullTextPaged(r.Context(), filter, page, pageSize, r.URL.Query().Get("compact") == "1")
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) loadFullTextVisibleItem(w http.ResponseWriter, r *http.Request) (*store.ItemJSON, bool) {
	item, err := s.store.GetInternalItemByKey(r.Context(), chiURLParam(r, "key"))
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return nil, false
	}
	if err != nil {
		s.writeInternal(w, err)
		return nil, false
	}
	if !store.InternalItemVisible(r.Context(), item, s.isEditor(r)) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return nil, false
	}
	return item, true
}

type fullTextJSON struct {
	ItemID         int             `json:"itemID"`
	State          string          `json:"state"`
	MineruBatchID  *string         `json:"mineruBatchId"`
	ModelVersion   *string         `json:"modelVersion"`
	ExtractedPages *int            `json:"extractedPages"`
	TotalPages     *int            `json:"totalPages"`
	MarkdownPath   *string         `json:"markdownPath"`
	AssetDir       *string         `json:"assetDir"`
	ErrCode        *string         `json:"errCode"`
	ErrMsg         *string         `json:"errMsg"`
	SubmittedAt    *string         `json:"submittedAt"`
	CompletedAt    *string         `json:"completedAt"`
	DateModified   *string         `json:"dateModified"`
	PlainText      *string         `json:"plainText"`
	TSV            *string         `json:"tsv"`
	IndexedAt      *string         `json:"indexedAt"`
	ItemKey        string          `json:"itemKey"`
	Markdown       json.RawMessage `json:"markdown,omitempty"`
	ImagesBaseURL  string          `json:"imagesBaseUrl,omitempty"`
}

func (s *Server) getInternalFullText(w http.ResponseWriter, r *http.Request) {
	item, ok := s.loadFullTextVisibleItem(w, r)
	if !ok {
		return
	}
	compact := r.URL.Query().Get("compact") == "1"
	row, err := s.store.FullTextForReader(r.Context(), item.Key, compact)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	if row == nil {
		writeJSON(w, http.StatusOK, struct {
			State   string `json:"state"`
			ItemKey string `json:"itemKey"`
		}{"idle", item.Key})
		return
	}
	result := fullTextJSON{
		ItemID: row.ItemID, State: row.State, MineruBatchID: row.MineruBatchID,
		ModelVersion: row.ModelVersion, ExtractedPages: row.ExtractedPages,
		TotalPages: row.TotalPages, MarkdownPath: row.MarkdownPath, AssetDir: row.AssetDir,
		ErrCode: row.ErrCode, ErrMsg: row.ErrMsg, SubmittedAt: row.SubmittedAt,
		CompletedAt: row.CompletedAt, DateModified: row.DateModified,
		PlainText: row.PlainText, TSV: row.TSV, IndexedAt: row.IndexedAt, ItemKey: item.Key,
	}
	if row.State == "done" && row.MarkdownPath != nil {
		raw, readErr := s.content.Markdown(r.Context(), item.Key, *row.MarkdownPath)
		if readErr == nil {
			result.Markdown, _ = json.Marshal(string(raw))
			if compact && len(bytes.TrimSpace(raw)) > 0 {
				result.PlainText = nil
			}
		}
		if readErr != nil {
			result.Markdown = json.RawMessage("null")
			msg := "markdown file missing: " + readErr.Error()
			result.ErrMsg = &msg
		}
		result.ImagesBaseURL = "/api/attachments/" + item.Key + "/fulltext"
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) getInternalFullTextStructure(w http.ResponseWriter, r *http.Request) {
	item, ok := s.loadFullTextVisibleItem(w, r)
	if !ok {
		return
	}
	row, err := s.store.FullTextStatus(r.Context(), item.Key)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	base := structure{
		State: "idle", ItemKey: item.Key,
		Outline: []outlineEntry{}, PublisherStamp: publisherStamp{Lines: []string{}},
		Figures: []figureEntry{}, Tables: []tableEntry{}, Equations: []equationEntry{},
		Charts: []chartEntry{}, References: []textEntry{}, Footnotes: []textEntry{},
	}
	if row == nil {
		writeJSON(w, http.StatusOK, base)
		return
	}
	base.State = row.State
	if row.State != "done" || row.AssetDir == nil {
		writeJSON(w, http.StatusOK, base)
		return
	}
	if err := s.fillStructure(r, &base); err != nil {
		s.log.Warn("read MinerU content list", "key", item.Key, "err", err)
	}
	writeJSON(w, http.StatusOK, base)
}
