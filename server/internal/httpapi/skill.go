package httpapi

import (
	_ "embed"
	"strings"
)

// Discovery indexes and the skill share a single-line frontmatter description.
//
//go:embed otero-open-api/SKILL.md
var skillMarkdownTemplate string

var (
	oteroOpenAPISkillName        = skillHeader("name")
	oteroOpenAPISkillDescription = skillHeader("description")
)

func skillHeader(field string) string {
	header, _, _ := strings.Cut(skillMarkdownTemplate, "\n---\n")
	for _, line := range strings.Split(header, "\n") {
		if value, ok := strings.CutPrefix(line, field+": "); ok {
			return strings.TrimSpace(value)
		}
	}
	panic("missing Otero skill header: " + field)
}

func buildSkillMarkdown(baseURL string) string {
	return strings.ReplaceAll(skillMarkdownTemplate, "__BASE_URL__", strings.TrimRight(baseURL, "/"))
}
