import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export default function SkillPreview({ agentsMd }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      skipHtml
      disallowedElements={['img', 'input']}
      components={{
        h1: ({ children }) => <h2>{children}</h2>,
        table: ({ children }) => (
          <div className="data-scroll">
            <table>{children}</table>
          </div>
        ),
      }}
    >
      {agentsMd.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')}
    </ReactMarkdown>
  );
}
