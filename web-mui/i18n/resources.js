const languages = new Map();
const namespaces = ['common', 'library', 'dashboard', 'admin', 'docs', 'item', 'journals'];

// The server sends the current language with the layout. Only a client-side
// language switch needs to fetch another dictionary.
export function dictionary(locale) {
  if (!languages.has(locale)) {
    const pending = Promise.all(
      namespaces.map(async (name) => {
        const { default: messages } = await import(`../locales/${locale}/${name}.json`);
        return [name, messages];
      }),
    )
      .then(Object.fromEntries)
      .catch((error) => {
        languages.delete(locale);
        throw error;
      });
    languages.set(locale, pending);
  }
  return languages.get(locale);
}
