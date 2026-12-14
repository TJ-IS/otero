package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"net/url"
	"strconv"
	"time"
)

// PDFSigner issues and validates short-lived attachment URLs.
//
// The signature is HMAC-SHA256 over "<attachmentKey>.<exp>" in base64url
// without padding, matching signPdfAccess() so a link minted by either
// implementation verifies in the other.
type PDFSigner struct {
	secret []byte
	ttl    time.Duration
}

// NewPDFSigner builds a signer. ttlSec mirrors OTERO_PDF_URL_TTL_SEC
// (default 600).
func NewPDFSigner(secret string, ttlSec int64) *PDFSigner {
	if ttlSec <= 0 {
		ttlSec = 600
	}
	return &PDFSigner{secret: []byte(secret), ttl: time.Duration(ttlSec) * time.Second}
}

// SignedPDFURL is the payload returned by the pdf-url endpoints.
type SignedPDFURL struct {
	AttachmentKey string `json:"attachmentKey"`
	URL           string `json:"url"`
	ExpiresAt     string `json:"expiresAt"`
	TTLSec        int64  `json:"ttlSec"`
}

func (p *PDFSigner) sign(key string, exp int64) string {
	mac := hmac.New(sha256.New, p.secret)
	fmt.Fprintf(mac, "%s.%d", key, exp)
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// Sign mints a URL plus its expiry.
func (p *PDFSigner) Sign(attachmentKey string) SignedPDFURL {
	ttl := int64(p.ttl / time.Second)
	exp := time.Now().Unix() + ttl
	sig := p.sign(attachmentKey, exp)

	qs := url.Values{}
	qs.Set("exp", strconv.FormatInt(exp, 10))
	qs.Set("sig", sig)
	path := "/api/attachments/" + url.PathEscape(attachmentKey) + "/file?" + qs.Encode()

	return SignedPDFURL{
		AttachmentKey: attachmentKey,
		URL:           path,
		ExpiresAt:     time.Unix(exp, 0).UTC().Format("2006-01-02T15:04:05.000Z"),
		TTLSec:        ttl,
	}
}

// Verify checks a signature and its expiry.
func (p *PDFSigner) Verify(attachmentKey string, exp int64, sig string) bool {
	if attachmentKey == "" || sig == "" {
		return false
	}
	if exp < time.Now().Unix() {
		return false
	}
	want := p.sign(attachmentKey, exp)
	// Both are base64url strings; constant-time compare of raw bytes.
	return hmac.Equal([]byte(sig), []byte(want))
}
