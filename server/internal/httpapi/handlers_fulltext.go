package httpapi

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
)

// fullTextResult is the /markdown payload. Field order matters.
type fullTextResult struct {
	ItemKey  string  `json:"itemKey"`
	State    string  `json:"state"`
	Markdown string  `json:"markdown"`
	ErrMsg   *string `json:"errMsg,omitempty"`
}

// loadMarkdown resolves the item, reads its MinerU markdown and returns the
// payload. It mirrors getFullText() + the "markdown not available" checks.
func (s *Server) loadMarkdown(r *http.Request, itemKey string) (*fullTextResult, string, bool) {
	row, err := s.store.FullTextStatus(r.Context(), itemKey)
	if err != nil {
		return nil, "", false
	}
	if row == nil {
		// No row at all: the Node service reports state "idle".
		return &fullTextResult{ItemKey: itemKey, State: "idle"}, "markdown not available", false
	}
	if row.State != "done" || row.MarkdownPath == nil {
		return &fullTextResult{ItemKey: itemKey, State: row.State}, "markdown not available", false
	}

	buf, err := s.content.Markdown(r.Context(), itemKey, *row.MarkdownPath)
	if err != nil {
		// The row claims "done" but the object is gone. Node degrades to a null
		// markdown plus errMsg rather than failing the request.
		msg := "markdown file missing"
		if errors.Is(err, storage.ErrNotFound) {
			return &fullTextResult{ItemKey: itemKey, State: row.State, ErrMsg: &msg}, "markdown not available", false
		}
		s.log.Error("read markdown", "key", itemKey, "err", err)
		return nil, "", false
	}
	if len(buf) == 0 {
		return &fullTextResult{ItemKey: itemKey, State: row.State}, "markdown not available", false
	}
	return &fullTextResult{
		ItemKey:  itemKey,
		State:    row.State,
		Markdown: string(buf),
	}, "", true
}

// getItemMarkdownByKey serves GET /api/open/v1/items/{key}/markdown.
func (s *Server) getItemMarkdownByKey(w http.ResponseWriter, r *http.Request) {
	item, err := s.store.GetItemByKey(r.Context(), chiURLParam(r, "key"))
	if err != nil {
		s.writeItemError(w, err, "item not found")
		return
	}
	res, notAvailable, ok := s.loadMarkdown(r, item.Key)
	if !ok {
		if res != nil {
			writeJSON(w, http.StatusNotFound, struct {
				Error   string `json:"error"`
				ItemKey string `json:"itemKey,omitempty"`
				State   string `json:"state,omitempty"`
			}{notAvailable + " for item", item.Key, res.State})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
		return
	}
	writeJSON(w, http.StatusOK, res)
}

// getItemMarkdownByDoi serves GET /api/open/v1/items/by-doi/markdown.
func (s *Server) getItemMarkdownByDoi(w http.ResponseWriter, r *http.Request) {
	doi := store.NormalizeDOI(r.URL.Query().Get("doi"))
	item, err := s.store.GetItemByDoi(r.Context(), doi)
	if err != nil {
		if err.Error() == "doi is required" {
			s.writeFilterError(w, store.InvalidParameter("doi", "doi is required", "Supply a DOI or a doi.org URL"))
			return
		}
		s.writeItemError(w, err, "item not found for doi")
		return
	}
	res, _, ok := s.loadMarkdown(r, item.Key)
	if !ok {
		if res == nil {
			s.writeInternal(w, fmt.Errorf("read full text for %s", item.Key))
			return
		}
		state := res.State
		writeJSON(w, http.StatusNotFound, struct {
			Error   string `json:"error"`
			DOI     string `json:"doi"`
			ItemKey string `json:"itemKey"`
			State   string `json:"state,omitempty"`
		}{"markdown not available for doi", doi, item.Key, state})
		return
	}
	writeJSON(w, http.StatusOK, struct {
		DOI      string `json:"doi"`
		ItemKey  string `json:"itemKey"`
		State    string `json:"state"`
		Markdown string `json:"markdown"`
	}{doi, res.ItemKey, res.State, res.Markdown})
}

// pdfURLResult is the /pdf-url payload (before absoluteUrl is added).
type pdfURLResult struct {
	ItemKey       string `json:"itemKey"`
	AttachmentKey string `json:"attachmentKey"`
	URL           string `json:"url"`
	ExpiresAt     string `json:"expiresAt"`
	TTLSec        int64  `json:"ttlSec"`
}

// buildPDFURL returns the signed URL, or (nil, nil) when the item has no PDF
// attachment. A non-nil error is an internal failure.
func (s *Server) buildPDFURL(ctx context.Context, itemKey string, itemID int) (*pdfURLResult, error) {
	attachmentKey, _, err := s.store.FindPDF(ctx, itemID, "")
	if err != nil {
		return nil, err
	}
	if attachmentKey == "" {
		return nil, nil
	}
	signed := s.pdfSigner.Sign(attachmentKey)
	return &pdfURLResult{
		ItemKey:       itemKey,
		AttachmentKey: attachmentKey,
		URL:           signed.URL,
		ExpiresAt:     signed.ExpiresAt,
		TTLSec:        signed.TTLSec,
	}, nil
}

// getItemPDFURLByKey serves GET /api/open/v1/items/{key}/pdf-url.
func (s *Server) getItemPDFURLByKey(w http.ResponseWriter, r *http.Request) {
	item, err := s.store.GetItemByKey(r.Context(), chiURLParam(r, "key"))
	if err != nil {
		s.writeItemError(w, err, "item not found")
		return
	}
	res, err := s.buildPDFURL(r.Context(), item.Key, item.ID)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	if res == nil {
		writeJSON(w, http.StatusNotFound, struct {
			Error   string `json:"error"`
			ItemKey string `json:"itemKey"`
		}{"pdf not available for item", item.Key})
		return
	}
	writeJSON(w, http.StatusOK, withAbsolute(res, requestBaseURL(r)))
}

// getItemPDFURLByDoi serves GET /api/open/v1/items/by-doi/pdf-url.
func (s *Server) getItemPDFURLByDoi(w http.ResponseWriter, r *http.Request) {
	doi := store.NormalizeDOI(r.URL.Query().Get("doi"))
	item, err := s.store.GetItemByDoi(r.Context(), doi)
	if err != nil {
		if err.Error() == "doi is required" {
			s.writeFilterError(w, store.InvalidParameter("doi", "doi is required", "Supply a DOI or a doi.org URL"))
			return
		}
		s.writeItemError(w, err, "item not found for doi")
		return
	}
	res, err := s.buildPDFURL(r.Context(), item.Key, item.ID)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	if res == nil {
		writeJSON(w, http.StatusNotFound, struct {
			Error   string `json:"error"`
			DOI     string `json:"doi"`
			ItemKey string `json:"itemKey"`
		}{"pdf not available for doi", doi, item.Key})
		return
	}
	writeJSON(w, http.StatusOK, withAbsoluteDOI(res, doi, requestBaseURL(r)))
}

func withAbsolute(r *pdfURLResult, base string) any {
	// Key order follows the Node response: the spread of `result` first, then
	// absoluteUrl appended by the route.
	return struct {
		ItemKey       string `json:"itemKey"`
		AttachmentKey string `json:"attachmentKey"`
		URL           string `json:"url"`
		ExpiresAt     string `json:"expiresAt"`
		TTLSec        int64  `json:"ttlSec"`
		AbsoluteURL   string `json:"absoluteUrl"`
	}{r.ItemKey, r.AttachmentKey, r.URL, r.ExpiresAt, r.TTLSec, base + r.URL}
}

func withAbsoluteDOI(r *pdfURLResult, doi, base string) any {
	return struct {
		DOI           string `json:"doi"`
		ItemKey       string `json:"itemKey"`
		AttachmentKey string `json:"attachmentKey"`
		URL           string `json:"url"`
		ExpiresAt     string `json:"expiresAt"`
		TTLSec        int64  `json:"ttlSec"`
		AbsoluteURL   string `json:"absoluteUrl"`
	}{doi, r.ItemKey, r.AttachmentKey, r.URL, r.ExpiresAt, r.TTLSec, base + r.URL}
}

// getAttachmentFile serves GET /api/attachments/{key}/file, enforcing the
// signed exp+sig query parameters.
func (s *Server) getAttachmentFile(w http.ResponseWriter, r *http.Request) {
	key := chiURLParam(r, "key")
	expRaw := r.URL.Query().Get("exp")
	sig := r.URL.Query().Get("sig")

	exp, err := strconv.ParseInt(expRaw, 10, 64)
	if err != nil || !s.pdfSigner.Verify(key, exp, sig) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "attachment not found"})
		return
	}

	objPath, contentType, version, err := s.store.AttachmentPath(r.Context(), key)
	if err != nil {
		s.writeInternal(w, err)
		return
	}
	if objPath == "" {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "attachment not found"})
		return
	}

	if version != "" {
		version = objPath + ":" + version
	}
	rc, size, err := s.pdfs.Open(r.Context(), version, func(ctx context.Context) (io.ReadCloser, int64, error) {
		return s.objects.Open(ctx, objPath)
	})
	if err != nil {
		if errors.Is(err, storage.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "file missing"})
			return
		}
		s.writeInternal(w, err)
		return
	}
	defer rc.Close()

	if contentType == "" || !strings.Contains(strings.ToLower(contentType), "pdf") {
		contentType = "application/pdf"
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Disposition", fmt.Sprintf(`inline; filename="%s.pdf"`, key))
	if seekable, ok := rc.(io.ReadSeeker); ok {
		http.ServeContent(w, r, key+".pdf", time.Time{}, seekable)
		return
	}
	if size > 0 {
		w.Header().Set("Content-Length", strconv.FormatInt(size, 10))
	}
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, rc)
}
