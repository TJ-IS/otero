const languages = new Map();
const sections = {
  library: ['library', 'item'],
  search: ['library', 'item', 'journals'],
  items: ['item'],
  authors: ['item'],
  journals: ['journals'],
  dashboard: ['dashboard', 'item'],
  docs: ['docs'],
  admin: ['admin', 'item', 'library'],
};

export function sectionName(value) {
  return Object.hasOwn(sections, value) ? value : '';
}

// The shell needs navigation labels from three other namespaces on every page.
// Keep the full page translations out of the initial server response.
export function dictionary(locale, route, initial = null) {
  const section = sectionName(route);
  const key = `${locale}/${section}`;
  if (!languages.has(key)) {
    const required = sections[section] || [];
    const namespaces = new Set(['common', 'dashboard', 'docs', 'admin', ...required]);
    const pending = Promise.all(
      Array.from(namespaces, async (name) => {
        // A same-language navigation can reuse the shell and any complete
        // namespaces already sent by the server.
        const existing = initial?.bundles[name];
        if (existing && (!required.includes(name) || sections[initial.section]?.includes(name))) {
          return [name, existing];
        }
        const { default: messages } = await import(`../locales/${locale}/${name}.json`);
        if (name === 'common' || required.includes(name)) return [name, messages];
        const labels = { nav: messages.nav };
        if (name === 'dashboard') labels.authors = { statsTitle: messages.authors.statsTitle };
        return [name, labels];
      }),
    )
      .then((entries) => ({ section, bundles: Object.fromEntries(entries) }))
      .catch((error) => {
        languages.delete(key);
        throw error;
      });
    languages.set(key, pending);
  }
  return languages.get(key);
}
