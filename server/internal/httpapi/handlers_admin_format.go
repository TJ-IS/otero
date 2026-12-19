package httpapi

import (
	"math"
	"net"
	"net/url"
	"strconv"
	"strings"
)

func maskConnectionString(connectionString string) string {
	if connectionString == "" {
		return "[not configured]"
	}
	parsed, err := url.Parse(connectionString)
	if err != nil {
		return "[invalid connection string]"
	}
	if parsed.User != nil {
		if password, ok := parsed.User.Password(); ok && password != "" {
			parsed.User = url.UserPassword(parsed.User.Username(), "****")
		}
	}
	return strings.ReplaceAll(strings.ReplaceAll(parsed.String(), "%2A%2A%2A%2A", "****"), "%2a%2a%2a%2a", "****")
}

func maskCredential(credential string) string {
	if credential == "" {
		return "[not set]"
	}
	if len(credential) <= 8 {
		return "****"
	}
	return credential[:4] + "****" + credential[len(credential)-4:]
}

func formatBytes(bytes int64) string {
	if bytes == 0 {
		return "0 Bytes"
	}
	sizes := []string{"Bytes", "KB", "MB", "GB", "TB"}
	value := float64(bytes)
	index := int(math.Floor(math.Log(value) / math.Log(1024)))
	if index < 0 {
		index = 0
	}
	if index >= len(sizes) {
		index = len(sizes) - 1
	}
	scaled := math.Round((value/math.Pow(1024, float64(index)))*100) / 100
	return strconv.FormatFloat(scaled, 'f', -1, 64) + " " + sizes[index]
}

// adminEndpointPort returns the port for the status page when the endpoint does
// not include one.
func adminEndpointPort(endpoint string, configured int, useSSL bool) int {
	if configured > 0 {
		return configured
	}
	if _, port, err := net.SplitHostPort(endpoint); err == nil {
		if parsed, err := strconv.Atoi(port); err == nil {
			return parsed
		}
	}
	return 9000
}
