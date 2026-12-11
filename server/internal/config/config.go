// Package config loads runtime settings from the environment.
package config

import (
	"fmt"
	"net"
	"net/url"
	"os"
	"path/filepath"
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
