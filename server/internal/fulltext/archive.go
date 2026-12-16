package fulltext

import (
	"archive/zip"
	"bytes"
	"compress/flate"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"io/fs"
	"maps"
	"path"
	"slices"
	"strings"

	"github.com/TJ-IS/otero-go/internal/storage"
)

const (
	maxEntry     = 64 << 20
	maxBundle    = 256 << 20
	manifestName = ".otero-manifest.json"
	archiveDir   = ".archives"
)

type Entry struct {
	Offset  int64  `json:"offset"`
	Length  int64  `json:"length"`
	Size    int64  `json:"size"`
	SHA256  string `json:"sha256"`
	Deflate bool   `json:"deflate,omitempty"`
}

type Manifest struct {
	Format     int               `json:"format"`
	Key        string            `json:"key"`
	Markdown   string            `json:"markdown"`
	Structure  string            `json:"structure,omitempty"`
	LegacyList string            `json:"legacyList,omitempty"`
	Files      map[string]Entry  `json:"files"`
	PDFs       map[string]string `json:"pdfs,omitempty"`
}

type Bundle struct {
	Manifest                     Manifest
	Version                      string
	ArchivePath                  string
	MarkdownGzip, V2Gzip, V1Gzip []byte
	LegacyFiles                  map[string]string
}

func digest(data []byte) string {
	h := sha256.Sum256(data)
	return hex.EncodeToString(h[:])
}

func validMember(name string) bool {
	return fs.ValidPath(name) && name != "." && !strings.ContainsAny(name, "\\\x00") && name != manifestName && name != archiveDir && !strings.HasPrefix(name, archiveDir+"/")
}

func debugFile(name string) bool {
	if strings.Contains("/"+name, "/images/") {
		return false
	}
	base := path.Base(name)
	return base == "layout.json" || strings.HasSuffix(base, "_model.json")
}

func compressed(raw []byte) ([]byte, error) {
	var out bytes.Buffer
	w, err := gzip.NewWriterLevel(&out, 3)
	if err != nil {
		return nil, err
	}
	if _, err = w.Write(raw); err != nil {
		return nil, err
	}
	if err = w.Close(); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

func (e Entry) check(raw []byte) error {
	if int64(len(raw)) != e.Size || digest(raw) != e.SHA256 {
		return errors.New("MinerU member checksum mismatch")
	}
	return nil
}

func (e Entry) decompress(r io.ReadCloser) ([]byte, error) {
	defer r.Close()
	if e.Size < 0 || e.Size > maxEntry {
		return nil, errors.New("invalid member size")
	}
	raw, err := io.ReadAll(io.LimitReader(r, e.Size+1))
	if err != nil {
		return nil, err
	}
	return raw, e.check(raw)
}

func (e Entry) read(ctx context.Context, objects storage.Store, archive string) ([]byte, error) {
	if e.Length == 0 {
		return []byte{}, e.check(nil)
	}
	data, err := storage.ReadBytes(ctx, objects, archive, e.Offset, e.Length, maxBundle)
	if err != nil {
		return nil, err
	}
	if e.Deflate {
		return e.decompress(flate.NewReader(bytes.NewReader(data)))
	}
	return data, e.check(data)
}

func (m Manifest) v2Name() string {
	if strings.HasSuffix(m.Structure, "_v2.json") {
		return m.Structure
	}
	return PickList(slices.Sorted(maps.Keys(m.Files)), true)
}

func (b *Bundle) setContent(files map[string][]byte) error {
	m := b.Manifest
	var err error
	b.MarkdownGzip, err = compressed(files[m.Markdown])
	if err != nil {
		return err
	}
	if name := m.v2Name(); name != "" {
		b.V2Gzip, err = compressed(files[name])
		if err != nil {
			return err
		}
	}
	if m.Structure != "" && !strings.HasSuffix(m.Structure, "_v2.json") {
		b.V1Gzip, err = compressed(files[m.Structure])
	}
	return err
}

func (b *Bundle) markdown() ([]byte, error) {
	return b.Manifest.Files[b.Manifest.Markdown].gunzip(b.MarkdownGzip)
}

func (e Entry) gunzip(data []byte) ([]byte, error) {
	r, err := gzip.NewReader(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	return e.decompress(r)
}

// buildBundle keeps the exact MinerU bytes. Only a proven equivalent v1 and
// known debug output are omitted. All images, even unreferenced ones, survive.
func buildBundle(key, markdown string, files map[string][]byte, warm, legacy bool, pdfs map[string]string) (*Bundle, []byte, error) {
	if !validMember(key) || strings.Contains(key, "/") || len(files[markdown]) == 0 {
		return nil, nil, errors.New("invalid item or empty markdown")
	}
	names := make([]string, 0, len(files))
	var total int64
	for name, data := range files {
		total += int64(len(data))
		if !validMember(name) || len(data) > maxEntry || total > maxBundle {
			return nil, nil, fmt.Errorf("invalid member or size for %q", name)
		}
		names = append(names, name)
	}
	slices.Sort(names)
	v1, v2 := PickList(names, false), PickList(names, true)
	m := Manifest{Format: 1, Key: key, Markdown: markdown, Structure: v1, Files: make(map[string]Entry), PDFs: pdfs}
	if v1 == "" || (v2 != "" && path.Dir(v1) == path.Dir(v2) && equivalentLists(files[v1], files[v2])) {
		m.Structure, m.LegacyList = v2, v1
	}
	if m.Structure != "" {
		if _, err := DecodeBlocks(m.Structure, files[m.Structure]); err != nil {
			return nil, nil, fmt.Errorf("invalid structure: %w", err)
		}
	}
	b := &Bundle{Manifest: m}
	if legacy && !warm {
		b.LegacyFiles = make(map[string]string)
	}
	var buf bytes.Buffer
	w := zip.NewWriter(&buf)
	w.RegisterCompressor(zip.Deflate, func(out io.Writer) (io.WriteCloser, error) { return flate.NewWriter(out, 3) })
	for _, name := range names {
		raw := files[name]
		e := Entry{Size: int64(len(raw)), SHA256: digest(raw)}
		if b.LegacyFiles != nil {
			b.LegacyFiles[name] = e.SHA256
		}
		if name == m.LegacyList || debugFile(name) {
			continue
		}
		if strings.HasSuffix(name, "_origin.pdf") && !strings.Contains("/"+name, "/images/") && slices.Contains(slices.Collect(maps.Values(pdfs)), e.SHA256) {
			continue
		}
		if !warm {
			method := zip.Store
			if !strings.Contains("/"+name, "/images/") && (strings.HasSuffix(name, ".json") || strings.HasSuffix(name, ".md")) {
				method = zip.Deflate
				e.Deflate = true
			}
			// Use pre-compressed payloads and CreateRaw so that compressed
			// lengths and offsets are available to the embedded manifest.
			payload := raw
			if e.Deflate {
				var out bytes.Buffer
				d, err := flate.NewWriter(&out, 3)
				if err != nil {
					return nil, nil, err
				}
				if _, err = d.Write(raw); err != nil {
					return nil, nil, err
				}
				if err = d.Close(); err != nil {
					return nil, nil, err
				}
				payload = out.Bytes()
			}
			e.Length = int64(len(payload))
			dest, err := w.CreateRaw(&zip.FileHeader{Name: name, Method: method, ReaderVersion: 20, CRC32: crc32.ChecksumIEEE(raw), CompressedSize64: uint64(len(payload)), UncompressedSize64: uint64(len(raw))})
			if err != nil {
				return nil, nil, err
			}
			if err = w.Flush(); err != nil {
				return nil, nil, err
			}
			e.Offset = int64(buf.Len())
			if _, err = dest.Write(payload); err != nil {
				return nil, nil, err
			}
		}
		m.Files[name] = e
	}
	if err := b.setContent(files); err != nil {
		return nil, nil, err
	}
	manifest, err := json.Marshal(m)
	if err != nil {
		return nil, nil, err
	}
	if warm {
		b.Version = digest(manifest)
		return b, nil, nil
	}
	entry, err := w.Create(manifestName)
	if err != nil {
		return nil, nil, err
	}
	if _, err = entry.Write(manifest); err != nil {
		return nil, nil, err
	}
	if err = w.Close(); err != nil {
		return nil, nil, err
	}
	if buf.Len() > maxBundle {
		return nil, nil, errors.New("archive exceeds size limit")
	}
	b.Version = digest(buf.Bytes())
	b.ArchivePath = archivePath(key, b.Version)
	return b, buf.Bytes(), nil
}

func archivePath(key, version string) string {
	return path.Join(storage.AssetDirForKey(key), archiveDir, version+".zip")
}

// Recover can rebuild the online content and offsets solely from the ZIP.
func Recover(key, version string, raw []byte) (*Bundle, error) {
	if digest(raw) != version {
		return nil, errors.New("archive checksum mismatch")
	}
	z, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		return nil, err
	}
	reader, err := z.Open(manifestName)
	if err != nil {
		return nil, err
	}
	defer reader.Close()
	b := &Bundle{Version: version, ArchivePath: archivePath(key, version)}
	if err := json.NewDecoder(io.LimitReader(reader, maxEntry)).Decode(&b.Manifest); err != nil {
		return nil, err
	}
	m := b.Manifest
	if m.Format != 1 || m.Key != key || len(m.Files)+1 != len(z.File) {
		return nil, errors.New("unexpected archive manifest")
	}
	files := map[string][]byte{}
	var total int64
	for _, file := range z.File {
		if file.Name == manifestName {
			continue
		}
		e, ok := m.Files[file.Name]
		offset, err := file.DataOffset()
		total += e.Size
		if !ok || !validMember(file.Name) || err != nil || offset != e.Offset || int64(file.CompressedSize64) != e.Length || int64(file.UncompressedSize64) != e.Size || (file.Method == zip.Deflate) != e.Deflate || total > maxBundle {
			return nil, fmt.Errorf("invalid entry %q", file.Name)
		}
		if _, exists := files[file.Name]; exists {
			return nil, errors.New("duplicate member")
		}
		r, err := file.Open()
		if err != nil {
			return nil, err
		}
		data, err := e.decompress(r)
		if err != nil {
			return nil, err
		}
		files[file.Name] = data
	}
	if len(files[m.Markdown]) == 0 {
		return nil, errors.New("missing markdown")
	}
	if m.Structure != "" {
		if _, err := DecodeBlocks(m.Structure, files[m.Structure]); err != nil {
			return nil, err
		}
	}
	return b, b.setContent(files)
}
