package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/TJ-IS/otero-go/internal/store"
)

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
