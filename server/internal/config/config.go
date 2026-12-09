// Package config loads runtime settings from the environment.
package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
)

// Config holds every setting the server needs at startup.
type Config struct {
	DatabaseURL   string
	Host          string
	Port          int
	PublicBaseURL string

	AuthSecret       string
	AuthTTLSec       int64
	NonceTTLSec      int64
	PDFSigningSecret string
	PDFURLTTLSec     int64
	EditorWhitelist  []string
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

	base := os.Getenv("PUBLIC_BASE_URL")
	if base == "" {
		base = "https://ais-basket.xyz"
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
		AuthSecret:       envOr("OTERO_AUTH_SECRET", "dev-insecure-secret"),
		AuthTTLSec:       envInt64("OTERO_AUTH_JWT_TTL_SEC", 60*60*24*7),
		NonceTTLSec:      envInt64("OTERO_AUTH_NONCE_TTL_SEC", 300),
		PDFSigningSecret: os.Getenv("OTERO_PDF_SIGNING_SECRET"),
		PDFURLTTLSec:     envInt64("OTERO_PDF_URL_TTL_SEC", 600),
		EditorWhitelist:  whitelist,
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
