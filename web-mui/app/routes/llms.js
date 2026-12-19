export function loader() {
  const origin = new URL(process.env.PUBLIC_BASE_URL || 'https://ais-basket.xyz').origin;
  const body = `# Otero

> Otero is a read-only literature library and Open API for AIS Basket, UTD24 and FT50 journals. Browse metadata, search articles and authors, view corpus stats, and fetch structured full text when available.

All public endpoints are GET-only. Pass the same \`scope\` with every request. The HTTP default is \`ais\`. Agents should explicitly choose \`all\` for unrestricted research. Use \`utd24\`, \`ft50\` or \`all\` for the other lists or their deduplicated union. Only non-deleted top-level records in the selected scope are visible. Journal articles require a DOI. Include \`resources=1\` for PDF and full-text availability.

## Research

- [Discover editions](${origin}/api/open/v1/scopes?view=compact)
- [Exact journal names](${origin}/api/open/v1/journals?scope=all)
- [Screen titles and abstracts](${origin}/api/open/v1/articles?scope=all&q=digital%20transformation&searchIn=titleAbstract&match=phrase&view=compact&resources=1&pageSize=10)
- Use matchedFields and snippet to screen papers. Try searchIn=fullText for supplemental mentions. Follow key for metadata, parts=outline on structure, or citation export.

## Docs

- [Open API reference](${origin}/en/docs/api): Human-readable endpoint list and filter contract
- [Agent skill (UI)](${origin}/en/docs/agents): Install with \`npx skills add ${origin}\` (scheme required)
- [Agent skill (raw)](${origin}/api/open/v1/SKILL.md): Live Markdown skill for autonomous agents
- [Agent skill discovery](${origin}/.well-known/agent-skills/index.json): well-known index for the skills CLI

## Site

- [Journal lists and versions](${origin}/api/open/v1/scopes)
- [Journals](${origin}/en/journals?scope=all)
- [Library](${origin}/en/library): Browse literature
- [Search](${origin}/en/search): Full-text and metadata search
- [Dashboard](${origin}/en/dashboard): Corpus overview, journals, timeline, author graph

## Optional

- [Sitemap](${origin}/sitemap.xml)
`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
