package httpapi

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/TJ-IS/otero-go/internal/ingest"
	"github.com/TJ-IS/otero-go/internal/store"
)

const importPDFLimit = 200 * 1024 * 1024

func (s *Server) postImportPDF(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, importPDFLimit+4*1024*1024)
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": `pdf file required (field name: "pdf")`})
		return
	}
	file, header, err := r.FormFile("pdf")
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": `pdf file required (field name: "pdf")`})
		return
	}
	defer file.Close()

	ext := strings.ToLower(filepath.Ext(header.Filename))
	if ext == "" {
		ext = ".pdf"
	}
	uploadDir := filepath.Join(os.TempDir(), "otero-uploads")
	if err := os.MkdirAll(uploadDir, 0o755); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	temp, err := os.CreateTemp(uploadDir, "upload-*"+ext)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	tempPath := temp.Name()
	defer os.Remove(tempPath)
	if _, err := io.Copy(temp, io.LimitReader(file, importPDFLimit+1)); err != nil {
		temp.Close()
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	if err := temp.Close(); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	if stat, err := os.Stat(tempPath); err == nil && stat.Size() > importPDFLimit {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "File too large"})
		return
	}

	attachment, parent, source, err := ingest.ImportPDF(r.Context(), s.store, s.objects, tempPath, false)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusCreated, struct {
		Attachment       *store.AttachmentJSON `json:"attachment"`
		Parent           *store.ItemJSON       `json:"parent"`
		RecognizedSource *string               `json:"recognizedSource"`
	}{attachment, parent, &source})
}
