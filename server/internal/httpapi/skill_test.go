package httpapi

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPublicSkillBehindProxy(t *testing.T) {
	server := &Server{}
	request := httptest.NewRequest(http.MethodGet, "http://localhost:8090/api/open/v1/SKILL.md", nil)
	request.Header.Set("X-Forwarded-Proto", "https, http")
	request.Header.Set("X-Forwarded-Host", "papers.example:8443, localhost:3100")
	const origin = "https://papers.example:8443"
	if got := requestBaseURL(request); got != origin {
		t.Fatalf("incorrect origin: %q", got)
	}
	body, index := httptest.NewRecorder(), httptest.NewRecorder()
	server.getSkillMarkdown(body, request)
	server.getAgentSkillsIndex(index, request)
	var discovery struct {
		Skills []struct{ Name, Description, Digest, URL string }
	}
	if err := json.Unmarshal(index.Body.Bytes(), &discovery); err != nil || len(discovery.Skills) != 1 {
		t.Fatalf("invalid index: %s", index.Body.String())
	}
	entry := discovery.Skills[0]
	md := body.Body.String()
	if entry.Name != "otero-open-api" || entry.URL != entry.Name+"/SKILL.md" ||
		entry.Description == "" || !strings.Contains(md, "description: "+entry.Description+"\n") ||
		entry.Digest != fmt.Sprintf("sha256:%x", sha256.Sum256(body.Body.Bytes())) ||
		!strings.Contains(md, origin+"/api/open/v1/articles") || strings.Contains(md, "__BASE_URL__") {
		t.Fatal("discovery and rendered skill disagree")
	}
	request.Header.Set("X-Forwarded-Proto", "invalid")
	request.Header.Set("X-Forwarded-Host", "wrong/path")
	if got := requestBaseURL(request); got != "http://localhost:8090" {
		t.Fatalf("bad proxy fallback %q", got)
	}
}
