// Package mineru implements the MinerU batch upload and polling API.
package mineru

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
)

// Config controls the MinerU client.
type Config struct {
	Endpoint      string
	Tokens        []string
	ModelVersion  string
	Language      string
	EnableFormula bool
	EnableTable   bool
}

// Client submits local PDFs and queries batches.
type Client struct {
	cfg    Config
	http   *http.Client
	cursor atomic.Int64
	tokens sync.Map
}

// New builds a client. The caller owns its lifecycle.
func New(cfg Config) *Client {
	cfg.Endpoint = strings.TrimRight(cfg.Endpoint, "/")
	if cfg.Endpoint == "" {
		cfg.Endpoint = "https://mineru.net"
	}
	return &Client{cfg: cfg, http: &http.Client{}}
}

// Error is an API error with optional MinerU business code.
type Error struct {
	Status  int
	Code    string
	Message string
}

func (e *Error) Error() string { return e.Message }

// CodeIs compares a MinerU business code in either numeric or string form.
func (e *Error) CodeIs(code string) bool {
	return e != nil && e.Code != "" && e.Code == code
}

// SubmitInput describes one local PDF to submit.
type SubmitInput struct {
	FilePath string
	FileName string
	Size     int64
}

type apiEnvelope struct {
	Code json.RawMessage `json:"code"`
	Msg  string          `json:"msg"`
	Data json.RawMessage `json:"data"`
}

type submitData struct {
	BatchID  string   `json:"batch_id"`
	FileURLs []string `json:"file_urls"`
}

// ExtractProgress is MinerU's per-file parse progress.
type ExtractProgress struct {
	ExtractedPages *int `json:"extracted_pages"`
	TotalPages     *int `json:"total_pages"`
}

// ExtractResult is one entry returned by extract-results/batch.
type ExtractResult struct {
	FileName        string           `json:"file_name"`
	State           string           `json:"state"`
	FullZipURL      string           `json:"full_zip_url"`
	ErrMsg          string           `json:"err_msg"`
	ExtractProgress *ExtractProgress `json:"extract_progress"`
}

// BatchResult is the query response for a batch.
type BatchResult struct {
	BatchID       string          `json:"batch_id"`
	ExtractResult []ExtractResult `json:"extract_result"`
}

// SubmitLocalPDF sends one file and uploads it to the signed object URL.
func (c *Client) SubmitLocalPDF(ctx context.Context, in SubmitInput) (string, error) {
	body := map[string]any{
		"files":          []map[string]string{{"name": in.FileName}},
		"model_version":  c.cfg.ModelVersion,
		"enable_formula": c.cfg.EnableFormula,
		"enable_table":   c.cfg.EnableTable,
		"language":       c.cfg.Language,
	}
	var batchID string
	err := c.withTokenRotation(ctx, "", false, func(token string) error {
		var response apiEnvelope
		status, err := c.doJSON(ctx, http.MethodPost, "/api/v4/file-urls/batch", token, body, &response)
		if err != nil {
			return err
		}
		code := codeText(response.Code)
		if status < 200 || status >= 300 || !codeIsZero(response.Code) {
			return apiError(status, code, fmt.Sprintf(
				"MinerU submit failed: HTTP %d %s (code %s)", status, response.Msg, displayCode(code)))
		}
		var data submitData
		if err := json.Unmarshal(response.Data, &data); err != nil {
			return fmt.Errorf("decode MinerU submit response: %w", err)
		}
		if len(data.FileURLs) == 0 {
			return errors.New("MinerU returned no upload url")
		}
		if err := c.upload(ctx, data.FileURLs[0], in); err != nil {
			return err
		}
		batchID = data.BatchID
		c.tokens.Store(data.BatchID, token)
		return nil
	})
	return batchID, err
}

func (c *Client) upload(ctx context.Context, url string, in SubmitInput) error {
	file, err := os.Open(in.FilePath)
	if err != nil {
		return err
	}
	defer file.Close()
	request, err := http.NewRequestWithContext(ctx, http.MethodPut, url, file)
	if err != nil {
		return err
	}
	request.ContentLength = in.Size
	response, err := c.http.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		raw, _ := io.ReadAll(io.LimitReader(response.Body, 200))
		return fmt.Errorf("MinerU OSS upload failed: HTTP %d %s", response.StatusCode, string(raw))
	}
	return nil
}

// DownloadZip streams a signed result archive to dest without buffering it.
func (c *Client) DownloadZip(ctx context.Context, url, dest string) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	response, err := c.http.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("zip download failed: HTTP %d", response.StatusCode)
	}
	file, err := os.Create(dest)
	if err != nil {
		return err
	}
	if _, err := io.Copy(file, response.Body); err != nil {
		_ = file.Close()
		return err
	}
	return file.Close()
}

// GetBatchResult returns the batch's per-file results. A batch submitted by
// this process is queried with the same token first, matching the Node client.
func (c *Client) GetBatchResult(ctx context.Context, batchID string) (*BatchResult, error) {
	if preferred, ok := c.tokens.Load(batchID); ok {
		return c.queryBatch(ctx, preferred.(string), batchID)
	}
	var result *BatchResult
	err := c.withTokenRotation(ctx, "", true, func(token string) error {
		next, err := c.queryBatch(ctx, token, batchID)
		if err != nil {
			return err
		}
		result = next
		c.tokens.Store(batchID, token)
		return nil
	})
	return result, err
}

func (c *Client) queryBatch(ctx context.Context, token, batchID string) (*BatchResult, error) {
	var response apiEnvelope
	status, err := c.doJSON(ctx, http.MethodGet, "/api/v4/extract-results/batch/"+urlPathEscape(batchID), token, nil, &response)
	if err != nil {
		return nil, err
	}
	code := codeText(response.Code)
	if status < 200 || status >= 300 || !codeIsZero(response.Code) {
		return nil, apiError(status, code, fmt.Sprintf(
			"MinerU query failed: HTTP %d %s (code %s)", status, response.Msg, displayCode(code)))
	}
	var data BatchResult
	if err := json.Unmarshal(response.Data, &data); err != nil {
		return nil, fmt.Errorf("decode MinerU query response: %w", err)
	}
	c.tokens.Store(batchID, token)
	return &data, nil
}

func (c *Client) doJSON(ctx context.Context, method, requestPath, token string, body any, out any) (int, error) {
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return 0, err
		}
		reader = bytes.NewReader(raw)
	}
	request, err := http.NewRequestWithContext(ctx, method, c.cfg.Endpoint+requestPath, reader)
	if err != nil {
		return 0, err
	}
	request.Header.Set("Authorization", "Bearer "+token)
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	if method == http.MethodGet {
		request.Header.Set("Accept", "*/*")
	}
	response, err := c.http.Do(request)
	if err != nil {
		return 0, err
	}
	defer response.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(response.Body, 64<<20))
	if err != nil {
		return response.StatusCode, err
	}
	if len(raw) == 0 {
		raw = []byte("{}")
	}
	if err := json.Unmarshal(raw, out); err != nil {
		return response.StatusCode, fmt.Errorf("decode MinerU response: %w", err)
	}
	return response.StatusCode, nil
}

func (c *Client) withTokenRotation(
	ctx context.Context,
	preferred string,
	alsoTryNotFound bool,
	fn func(string) error,
) error {
	if len(c.cfg.Tokens) == 0 {
		return errors.New("OTERO_MINERU_TOKEN is not set")
	}
	start := int(c.cursor.Load())
	if preferred != "" {
		for index, token := range c.cfg.Tokens {
			if token == preferred {
				start = index
				break
			}
		}
	}
	var lastErr error
	for offset := 0; offset < len(c.cfg.Tokens); offset++ {
		index := (start + offset) % len(c.cfg.Tokens)
		token := c.cfg.Tokens[index]
		lastErr = fn(token)
		if lastErr == nil {
			c.cursor.Store(int64(index))
			return nil
		}
		var apiErr *Error
		rotate := errors.As(lastErr, &apiErr) &&
			(apiErr.Status == http.StatusTooManyRequests ||
				apiErr.Status == http.StatusUnauthorized ||
				apiErr.Status == http.StatusForbidden ||
				apiErr.CodeIs("A0202") || apiErr.CodeIs("A0211") || apiErr.CodeIs("-60019"))
		if alsoTryNotFound && errors.As(lastErr, &apiErr) && apiErr.CodeIs("-60012") {
			rotate = true
		}
		if !rotate || offset == len(c.cfg.Tokens)-1 {
			return lastErr
		}
	}
	return lastErr
}

func apiError(status int, code, message string) *Error {
	return &Error{Status: status, Code: code, Message: message}
}

func codeText(raw json.RawMessage) string {
	if len(raw) == 0 || string(raw) == "null" {
		return ""
	}
	var text string
	if json.Unmarshal(raw, &text) == nil {
		return text
	}
	var number json.Number
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if decoder.Decode(&number) == nil {
		return number.String()
	}
	return strings.Trim(string(raw), `"`)
}

func codeIsZero(raw json.RawMessage) bool {
	code := codeText(raw)
	n, err := strconv.ParseFloat(code, 64)
	return err == nil && n == 0
}

func displayCode(code string) string {
	if code == "" {
		return "?"
	}
	return code
}

func urlPathEscape(value string) string {
	return strings.TrimPrefix(path.Clean("/"+value), "/")
}
