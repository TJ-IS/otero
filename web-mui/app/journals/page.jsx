import { JournalList, PageHeading, ResourceError } from '../../components/catalog';
import { getOpen } from '../../lib/api';

export const metadata = { title: 'Journals' };
export const dynamic = 'force-dynamic';

export default async function Journals() {
  const result = await getOpen('/journals').then(
    (data) => ({ data }),
    (error) => ({ error }),
  );
  return (
    <>
      <PageHeading
        title="Basket journals"
        description="The eleven journals in the AIS Senior Scholars’ Basket. Choose a journal to browse its articles."
      />
      {result.error && <ResourceError error={result.error} />}
      <JournalList journals={result.data?.journals} />
    </>
  );
}
