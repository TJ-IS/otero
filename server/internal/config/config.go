// Package config loads runtime settings from the environment.
package config

import (
	"fmt"
	"os"
	"strconv"
)

// Config holds every setting the server needs at startup.
type Config struct {
	DatabaseURL   string
	Host          string
	Port          int
	PublicBaseURL string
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

	return &Config{
		DatabaseURL:   dsn,
		Host:          host,
		Port:          port,
		PublicBaseURL: base,
	}, nil
}
