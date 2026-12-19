package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/TJ-IS/otero-go/internal/store"
)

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
		Filters:               f,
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

	content, _, err := s.store.ExportItems(r.Context(), opts, format)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Disposition", `attachment; filename="otero-export.`+ext+`"`)
	_, _ = w.Write([]byte(content))
}
