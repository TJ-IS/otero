import { redirect } from 'next/navigation';

export default async function DocsRoute({ params, searchParams }) {
  const { locale } = await params;
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) {
    for (const entry of [value].flat()) query.append(name, entry);
  }
  redirect(`/${locale}/docs/api${query.size ? `?${query}` : ''}`);
}
