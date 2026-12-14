package httpapi

import (
	"context"
	"crypto/md5"
	"encoding/hex"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/TJ-IS/otero-go/internal/metadata"
	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
)

const importPDFLimit = 200 * 1024 * 1024

var mappedFieldOrder = map[string][]string{
	"crossref": {
		"title", "publicationTitle", "volume", "issue", "pages", "date",
		"DOI", "ISSN", "url", "language", "publisher", "abstractNote",
	},
	"arxiv": {
		"title", "abstractNote", "date", "DOI", "url", "repository", "extra",
	},
	"openlibrary": {
		"title", "publisher", "place", "date", "numPages", "url",
		"abstractNote", "ISBN",
	},
	"fallback": {"title", "date", "DOI", "abstractNote"},
}

func orderMappedFields(source string, values map[string]string) *store.OrderedObject {
	fields := store.NewOrderedObject()
	for _, name := range mappedFieldOrder[source] {
		if value := values[name]; value != "" {
			fields.Set(name, value)
		}
	}
	return fields
}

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

	attachment, parent, source, err := s.importPDF(r, tempPath)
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

// importPDF ports importService.importPdf() for the HTTP route.
func (s *Server) importPDF(r *http.Request, sourcePath string) (*store.AttachmentJSON, *store.ItemJSON, string, error) {
	key, err := store.GenerateKey()
	if err != nil {
		return nil, nil, "", err
	}
	stat, err := os.Stat(sourcePath)
	if err != nil {
		return nil, nil, "", err
	}
	source, err := os.Open(sourcePath)
	if err != nil {
		return nil, nil, "", err
	}
	defer source.Close()
	hash := md5.New()
	objectPath := storage.ObjectPathForKey(key, "pdf")
	if err := s.objects.Put(r.Context(), objectPath, io.TeeReader(source, hash), stat.Size()); err != nil {
		return nil, nil, "", err
	}
	cleanupObject := true
	defer func() {
		if cleanupObject {
			_ = s.objects.Delete(context.Background(), objectPath)
		}
	}()

	attachment, err := s.store.CreateAttachment(r.Context(), store.AttachmentInput{
		LinkMode: 0, ContentType: "application/pdf", Path: objectPath,
		MD5: hex.EncodeToString(hash.Sum(nil)), MTime: stat.ModTime().UnixMilli(),
	})
	if err != nil {
		return nil, nil, "", err
	}

	extraction, err := metadata.ExtractPDF(sourcePath, 3)
	if err != nil {
		return nil, nil, "", err
	}
	sourceName, mapped := metadata.Recognize(r.Context(), extraction)

	fields := orderMappedFields(sourceName, mapped.Fields)
	creators := make([]store.CreatorInput, 0, len(mapped.Creators))
	for _, creator := range mapped.Creators {
		if creator.Name != "" && creator.FirstName == "" {
			name := creator.Name
			creators = append(creators, store.CreatorInput{
				LastName: &name, FieldMode: 1, CreatorType: creatorTypeOrAuthor(creator.CreatorType),
			})
			continue
		}
		firstName, lastName := creator.FirstName, creator.LastName
		fieldMode := creator.FieldMode
		creators = append(creators, store.CreatorInput{
			FirstName: &firstName, LastName: &lastName, FieldMode: fieldMode,
			CreatorType: creatorTypeOrAuthor(creator.CreatorType),
		})
	}
	parent, err := s.store.CreateItem(r.Context(), store.ItemMutation{
		ItemType: mapped.ItemType, Fields: fields, Creators: creators,
	})
	if err != nil {
		return nil, nil, "", err
	}
	if err := s.store.LinkAttachmentToParent(r.Context(), attachment.ID, parent.ID); err != nil {
		return nil, nil, "", err
	}
	cleanupObject = false
	return attachment, parent, sourceName, nil
}
