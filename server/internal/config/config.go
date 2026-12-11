// Package config loads runtime settings from the environment.
package config

import (
	"fmt"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

// Config holds every setting the server needs at startup.
type Config struct {
	DatabaseURL      string
	Host             string
	Port             int
	PublicBaseURL    string
	OperationsOrigin *url.URL

	AuthSecret       string
	AuthTTLSec       int64
	NonceTTLSec      int64
	PDFSigningSecret string
	PDFURLTTLSec     int64
	EditorWhitelist  []string

	// Object storage: STORAGE_TYPE=filesystem (StorageRoot) or s3 (R2/MinIO).
	StorageType    string
	StorageRoot    string
	StorageOverlay string
	S3Endpoint     string
	S3AccessKey    string
	S3SecretKey    string
	S3Bucket       string
	S3Region       string
	S3UseSSL       bool

	MinerU MinerUConfig
}

// MinerUConfig mirrors the Node MinerU client and worker settings.
type MinerUConfig struct {
	Endpoint string
	Tokens   []string

	ModelVersion string

	PollIntervalMS int
	MaxConcurrent  int

	EnableFormula bool
	EnableTable   bool
	Language      string

	SubmitConcurrency int
	SubmitIntervalMS  int
	SubmitMaxRetries  int
	SubmitRetryBaseMS int
	SubmitRetryMaxMS  int
}

// Load reads configuration from the environment. DATABASE_URL is required.
func Load() (*Config, error) {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		return nil, fmt.Errorf("DATABASE_URL is required")
	}

	port := 3000
	if raw := os.Getenv("OTERO_PORT"); raw != "" {
		p, err := strconv.Atoi(raw)
		if err != nil {
			return nil, fmt.Errorf("OTERO_PORT must be an integer: %w", err)
		}
		port = p
	}

	host := os.Getenv("OTERO_HOST")
	if host == "" {
		host = "127.0.0.1"
	}

	endpoint := os.Getenv("S3_ENDPOINT")
	if port := os.Getenv("S3_PORT"); endpoint != "" && port != "" {
		if _, _, err := net.SplitHostPort(endpoint); err != nil {
			endpoint = net.JoinHostPort(strings.Trim(endpoint, "[]"), port)
		}
	}

	base := os.Getenv("PUBLIC_BASE_URL")
	if base == "" {
		base = "https://ais-basket.xyz"
	}

	var operations *url.URL
	if raw := os.Getenv("OTERO_OPERATIONS_ORIGIN"); raw != "" {
		var err error
		operations, err = url.Parse(raw)
		if err != nil || (operations.Scheme != "http" && operations.Scheme != "https") || operations.Host == "" || operations.User != nil || (operations.Path != "" && operations.Path != "/") || operations.RawQuery != "" || operations.Fragment != "" {
			return nil, fmt.Errorf("OTERO_OPERATIONS_ORIGIN must be an HTTP origin")
		}
	}

	// Whitelist entries are lowercased, mirroring config.auth.editorWhitelist.
	var whitelist []string
	for _, part := range strings.Split(os.Getenv("OTERO_EDITOR_WHITELIST"), ",") {
		if a := strings.ToLower(strings.TrimSpace(part)); a != "" {
			whitelist = append(whitelist, a)
		}
	}

	return &Config{
		DatabaseURL:      dsn,
		Host:             host,
		Port:             port,
		PublicBaseURL:    base,
		OperationsOrigin: operations,
		AuthSecret:       envOr("OTERO_AUTH_SECRET", "dev-insecure-secret"),
		AuthTTLSec:       envInt64("OTERO_AUTH_JWT_TTL_SEC", 60*60*24*7),
		NonceTTLSec:      envInt64("OTERO_AUTH_NONCE_TTL_SEC", 300),
		PDFSigningSecret: os.Getenv("OTERO_PDF_SIGNING_SECRET"),
		PDFURLTTLSec:     envInt64("OTERO_PDF_URL_TTL_SEC", 600),
		EditorWhitelist:  whitelist,

		StorageType:    envOr("STORAGE_TYPE", "filesystem"),
		StorageOverlay: os.Getenv("OTERO_STORAGE_OVERLAY_DIR"),
		StorageRoot:    envOr("OTERO_STORAGE_DIR", filepath.Join(projectRoot(), "data", "storage")),
		S3Endpoint:     os.Getenv("S3_ENDPOINT"),
		S3AccessKey:    os.Getenv("S3_ACCESS_KEY"),
		S3SecretKey:    os.Getenv("S3_SECRET_KEY"),
		S3Bucket:       envOr("S3_BUCKET", "otero-pdfs"),
		S3Region:       envOr("S3_REGION", "auto"),
		S3UseSSL:       strings.EqualFold(os.Getenv("S3_USE_SSL"), "true"),

		MinerU: MinerUConfig{
			Endpoint:          envOr("OTERO_MINERU_ENDPOINT", "https://mineru.net"),
			Tokens:            parseMineruTokens(environment()),
			ModelVersion:      envOr("OTERO_MINERU_MODEL", "vlm"),
			PollIntervalMS:    envInt("OTERO_MINERU_POLL_MS", 15000),
			MaxConcurrent:     envInt("OTERO_MINERU_MAX_CONCURRENT", 3),
			EnableFormula:     !strings.EqualFold(os.Getenv("OTERO_MINERU_FORMULA"), "false"),
			EnableTable:       !strings.EqualFold(os.Getenv("OTERO_MINERU_TABLE"), "false"),
			Language:          envOr("OTERO_MINERU_LANGUAGE", "ch"),
			SubmitConcurrency: envInt("OTERO_MINERU_SUBMIT_CONCURRENCY", 2),
			SubmitIntervalMS:  envInt("OTERO_MINERU_SUBMIT_INTERVAL_MS", 800),
			SubmitMaxRetries:  envInt("OTERO_MINERU_SUBMIT_MAX_RETRIES", 5),
			SubmitRetryBaseMS: envInt("OTERO_MINERU_SUBMIT_RETRY_BASE_MS", 2000),
			SubmitRetryMaxMS:  envInt("OTERO_MINERU_SUBMIT_RETRY_MAX_MS", 60000),
		},
	}, nil
}

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func envInt64(key string, def int64) int64 {
	if raw := os.Getenv(key); raw != "" {
		if n, err := strconv.ParseInt(raw, 10, 64); err == nil {
			return n
		}
	}
	return def
}

func envInt(key string, def int) int {
	if raw := os.Getenv(key); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			return n
		}
	}
	return def
}

func environment() map[string]string {
	out := make(map[string]string)
	for _, entry := range os.Environ() {
		key, value, ok := strings.Cut(entry, "=")
		if ok {
			out[key] = value
		}
	}
	return out
}

// parseMineruTokens collects primary, list, and numbered token variables in
// the same order and with the same de-duplication as the Node implementation.
func parseMineruTokens(env map[string]string) []string {
	var out []string
	seen := make(map[string]bool)
	add := func(raw string) {
		for _, part := range strings.FieldsFunc(raw, func(r rune) bool {
			return r == ',' || r == ';' || r == ' ' || r == '\t' || r == '\n' || r == '\r'
		}) {
			token := strings.Trim(part, `"'`)
			if token == "" || seen[token] {
				continue
			}
			seen[token] = true
			out = append(out, token)
		}
	}
	add(env["OTERO_MINERU_TOKEN"])
	add(env["OTERO_MINERU_TOKENS"])

	type numbered struct {
		index int
		key   string
	}
	var keys []numbered
	for key := range env {
		if !strings.HasPrefix(key, "OTERO_MINERU_TOKEN_") {
			continue
		}
		rawIndex := strings.TrimPrefix(key, "OTERO_MINERU_TOKEN_")
		if rawIndex == "" {
			continue
		}
		index, err := strconv.Atoi(rawIndex)
		if err != nil || index < 0 {
			continue
		}
		keys = append(keys, numbered{index: index, key: key})
	}
	sort.Slice(keys, func(i, j int) bool { return keys[i].index < keys[j].index })
	for _, item := range keys {
		add(env[item.key])
	}
	return out
}

// projectRoot walks up from the working directory looking for go.mod, so the
// default storage root is stable regardless of where the binary is started.
func projectRoot() string {
	dir, err := os.Getwd()
	if err != nil {
		return "."
	}
	for i := 0; i < 8; i++ {
		if _, err := os.Stat(filepath.Join(dir, "go.mod")); err == nil {
			return filepath.Dir(dir) // go.mod lives in server/, data/ is one up
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			break
		}
		dir = parent
	}
	return "."
}
