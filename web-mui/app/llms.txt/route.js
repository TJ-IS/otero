import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export function GET() {
  const origin = process.env.PUBLIC_BASE_URL || 'https://ais-basket.xyz';
  const body = `# Otero

> Otero is a read-only literature library and Open API for the AIS Senior Scholars' Basket of Journals (11 information systems journals). Browse metadata, search articles and authors, view corpus stats, and fetch structured full text when available.

Otero does not modify the corpus through its public Open API. All open endpoints are GET-only. Only non-deleted, top-level items in the Basket whitelist are exposed.

## Docs

- [Open API reference](${origin}/docs/api): Human-readable endpoint list and filter contract
- [Agent skill (UI)](${origin}/docs/agents): Install with \`npx skills add ${origin}\` (scheme required)
- [Agent skill (raw)](${origin}/api/open/v1/SKILL.md): Live Markdown skill for autonomous agents
- [Agent skill discovery](${origin}/.well-known/agent-skills/index.json): well-known index for the skills CLI

## Site

- [Research portal](${origin}/): Overview, statistics, journals, and recently added literature
- [AIS Basket journals](${origin}/journals): The 11 AIS Senior Scholars' Basket journals
- [Library](${origin}/library): Browse Basket literature
- [Search](${origin}/search): Full-text and metadata search
- [Dashboard](${origin}/dashboard): Corpus overview, journals, timeline, author graph

## Optional

- [Sitemap](${origin}/sitemap.xml)
`;
  return new NextResponse(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
