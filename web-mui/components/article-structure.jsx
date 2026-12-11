import Typography from '@mui/material/Typography';

export function ArticleStructure({ data }) {
  if (!data?.pageCount)
    return <p className="empty-state">No extracted article structure is available.</p>;
  const visuals = [...data.figures, ...data.tables, ...data.charts].sort(
    (left, right) => left.pageIdx - right.pageIdx,
  );
  return (
    <div className="structure">
      {data.outline.length > 0 && (
        <section>
          <Typography variant="h3" component="h2">
            Outline
          </Typography>
          <ol>
            {data.outline.map(({ id, level, pageIdx, text }) => (
              <li
                key={id}
                style={{ marginInlineStart: `${Math.min(Math.max(level - 1, 0), 4)}em` }}
              >
                {text} <small>p. {pageIdx + 1}</small>
              </li>
            ))}
          </ol>
        </section>
      )}
      {visuals.length > 0 && (
        <section>
          <Typography variant="h3" component="h2">
            Figures and tables
          </Typography>
          {visuals.map(({ id, caption, footnote, imgUrl, pageIdx }) => (
            <figure key={id}>
              {imgUrl?.startsWith('/api/attachments/') && (
                <img
                  src={imgUrl}
                  alt={caption || `Illustration on page ${pageIdx + 1}`}
                  loading="lazy"
                />
              )}
              <figcaption>
                {caption && `${caption} · `}p. {pageIdx + 1}
              </figcaption>
              {footnote && <small>{footnote}</small>}
            </figure>
          ))}
        </section>
      )}
      {data.references.length > 0 && (
        <section>
          <Typography variant="h3" component="h2">
            References
          </Typography>
          <ol>
            {data.references.map(({ id, text }) => (
              <li key={id}>{text}</li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
