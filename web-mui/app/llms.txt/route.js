import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export function GET() {
  const origin = process.env.PUBLIC_BASE_URL || 'https://ais-basket.xyz';
  const body = `# Otero

> Otero is a read-only literature library and Open API for AIS Basket, UTD24 and FT50 journals. Browse metadata, search articles and authors, view corpus stats, and fetch structured full text when available.

All public endpoints are GET-only. Pass the same \`scope\` with every request. The default is \`ais\`. Use \`utd24\`, \`ft50\` or \`all\` for the other lists or their deduplicated union. Only non-deleted top-level records in the selected scope are visible. Journal articles require a DOI. Include \`resources=1\` for PDF and full-text availability.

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
  return new NextResponse(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
