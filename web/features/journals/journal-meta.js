import catalog from '../../../server/internal/catalog/journals.json' with { type: 'json' };
import ais from '../../../server/internal/catalog/lists/ais/v1.json' with { type: 'json' };

// SSR fallback during API upgrades. The original shelf labels JIT by its SAGE homepage.
export const JOURNAL_META = ais.members.map((name) => {
  const { abbr, publisher, homepage } = catalog.journals.find((journal) => journal.title === name);
  return { name, abbr, publisher: abbr === 'JIT' ? 'SAGE' : publisher, homepage };
});
