import Button from '@mui/material/Button';
import { PageHeading } from '../../../components/catalog';

export const metadata = { title: 'Agent documentation' };

export default function AgentDocs() {
  const publicOrigin = process.env.PUBLIC_BASE_URL || 'https://ais-basket.xyz';
  return (
    <>
      <PageHeading
        title="Agent documentation"
        description="Use Otero’s Open API to search, read and cite articles from the AIS Basket."
      />
      <pre className="code">
        <code>{`npx skills add ${publicOrigin}`}</code>
      </pre>
      <div className="docs-actions">
        <Button variant="contained" href="/api/open/v1/SKILL.md">
          Read SKILL.md
        </Button>
        <Button variant="outlined" href="/.well-known/agent-skills/index.json">
          Discovery index
        </Button>
      </div>
    </>
  );
}
