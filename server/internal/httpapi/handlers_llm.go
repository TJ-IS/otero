package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/TJ-IS/otero-go/internal/llm"
	"github.com/TJ-IS/otero-go/internal/store"
)

func (s *Server) postItemExtract(w http.ResponseWriter, r *http.Request) {
	result, err := s.extraction().Extract(r.Context(), chiURLParam(r, "key"))
	if err != nil {
		s.writeLLMError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) postItemExtractApply(w http.ResponseWriter, r *http.Request) {
	var body struct {
		FieldThreshold   *float64 `json:"fieldThreshold"`
		CreatorThreshold *float64 `json:"creatorThreshold"`
		TypeThreshold    *float64 `json:"typeThreshold"`
		Overwrite        bool     `json:"overwrite"`
	}
	if r.Body != nil && r.ContentLength != 0 {
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
	}
	fieldThreshold := 0.8
	if body.FieldThreshold != nil {
		fieldThreshold = *body.FieldThreshold
	}
	creatorThreshold := 0.8
	if body.CreatorThreshold != nil {
		creatorThreshold = *body.CreatorThreshold
	}
	typeThreshold := 0.9
	if body.TypeThreshold != nil {
		typeThreshold = *body.TypeThreshold
	}
	result, err := s.extraction().Extract(r.Context(), chiURLParam(r, "key"))
	if err != nil {
		s.writeLLMError(w, err)
		return
	}
	applied, err := s.extraction().Apply(r.Context(), chiURLParam(r, "key"), result,
		fieldThreshold, creatorThreshold, typeThreshold, body.Overwrite)
	if err != nil {
		s.writeLLMError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Extraction *llm.Extraction `json:"extraction"`
		Applied    *llm.Applied    `json:"applied"`
	}{result, applied})
}

func (s *Server) postExtractBatch(w http.ResponseWriter, r *http.Request) {
	if s.llmCfg.APIKey == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "未配置 OPENAI_API_KEY"})
		return
	}
	var body struct {
		Threshold     *float64 `json:"threshold"`
		TypeThreshold *float64 `json:"typeThreshold"`
		Limit         float64  `json:"limit"`
		DryRun        bool     `json:"dryRun"`
		Overwrite     bool     `json:"overwrite"`
	}
	if r.Body != nil && r.ContentLength != 0 {
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
	}
	fieldThreshold := 0.8
	if body.Threshold != nil {
		fieldThreshold = *body.Threshold
	}
	typeThreshold := 0.9
	if body.TypeThreshold != nil {
		typeThreshold = *body.TypeThreshold
	}
	all := []store.UnfiledFullTextItem{}
	for page := 1; ; page++ {
		items, total, err := s.store.ListUnfiledWithFulltextDone(r.Context(), page, 200)
		if err != nil {
			s.writeInternal(w, err)
			return
		}
		all = append(all, items...)
		if len(all) >= total || len(items) == 0 {
			break
		}
	}
	targets := all
	if body.Limit > 0 && int(body.Limit) < len(targets) {
		targets = targets[:int(body.Limit)]
	}

	results := []map[string]any{}
	applied, skipped, failed := 0, 0, 0
	for _, target := range targets {
		extraction, err := s.extraction().Extract(r.Context(), target.Key)
		if err != nil {
			results = append(results, map[string]any{"key": target.Key, "error": err.Error()})
			failed++
			continue
		}
		if body.DryRun {
			results = append(results, map[string]any{
				"key": target.Key, "extraction": extraction, "applied": nil,
			})
			skipped++
			continue
		}
		apply, err := s.extraction().Apply(r.Context(), target.Key, extraction,
			fieldThreshold, fieldThreshold, typeThreshold, body.Overwrite)
		if err != nil {
			results = append(results, map[string]any{"key": target.Key, "error": err.Error()})
			failed++
			continue
		}
		results = append(results, map[string]any{
			"key": target.Key, "extraction": extraction, "applied": apply,
		})
		if len(apply.AppliedFields) > 0 || apply.AppliedCreators || apply.TypeChanged {
			applied++
		} else {
			skipped++
		}
	}
	writeJSON(w, http.StatusOK, struct {
		Processed     int              `json:"processed"`
		Applied       int              `json:"applied"`
		Skipped       int              `json:"skipped"`
		Failed        int              `json:"failed"`
		Threshold     float64          `json:"threshold"`
		TypeThreshold float64          `json:"typeThreshold"`
		DryRun        bool             `json:"dryRun"`
		Results       []map[string]any `json:"results"`
	}{len(results), applied, skipped, failed, fieldThreshold, typeThreshold, body.DryRun, results})
}

func (s *Server) writeLLMError(w http.ResponseWriter, err error) {
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "条目未找到"})
		return
	}
	if strings.Contains(err.Error(), "条目未找到") {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": strings.TrimSpace(err.Error())})
		return
	}
	writeJSON(w, http.StatusBadRequest, map[string]string{"error": strings.TrimSpace(err.Error())})
}

func (s *Server) postItemCalibrate(w http.ResponseWriter, r *http.Request) {
	if !s.llm.Configured() {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "未配置 OPENAI_API_KEY"})
		return
	}
	key := chiURLParam(r, "key")
	item, err := s.store.GetInternalItemByKey(r.Context(), key)
	if err != nil {
		s.writeLLMError(w, err)
		return
	}
	markdown, err := s.extraction().Markdown(r.Context(), item.Key)
	if err != nil {
		s.writeLLMError(w, err)
		return
	}

	allowedFields, err := s.store.AllowedFieldsForType(r.Context(), item.ItemType)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	result, err := s.extraction().Calibrate(r.Context(), item, allowedFields, markdown)
	if err != nil {
		s.writeLLMError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) extraction() llm.Service {
	return llm.Service{DB: s.store, Content: s.content, Client: s.llm, Config: s.llmCfg, Log: s.log}
}
