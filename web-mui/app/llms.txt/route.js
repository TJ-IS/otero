import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export function GET() {
  const origin = process.env.PUBLIC_BASE_URL || 'https://ais-basket.xyz';
  const body = `# Otero

> A research library for the eleven journals in the AIS Senior Scholars’ Basket.

- [Open API documentation](${origin}/docs/api)
- [Agent skill](${origin}/api/open/v1/SKILL.md)
- [Skill discovery](${origin}/.well-known/agent-skills/index.json)
- [Library](${origin}/library)
- [Journals](${origin}/journals)
`;
  return new NextResponse(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
