package httpapi

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/TJ-IS/otero-go/internal/merkle"
)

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
