export function PageHeader({ title, description, actions, className = '' }) {
  return (
    <header className={`heading ${className}`}>
      <h1>{title}</h1>
      {actions && <div className="heading-tools">{actions}</div>}
      {description && <p>{description}</p>}
    </header>
  );
}
