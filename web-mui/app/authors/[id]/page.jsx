import Button from '@mui/material/Button';
import { workbenchEnabled, workbenchURL } from '../../../lib/workbench';
import { notFound } from 'next/navigation';
import {
  ArticleList,
  PageHeading,
  PageLinks,
  ResourceError,
  formatNumber,
} from '../../../components/catalog';
import { getOpen, readFilters } from '../../../lib/api';

export async function generateMetadata({ params }) {
  const { id } = await params;
  const author = await getOpen(
    `/authors/${encodeURIComponent(id)}/items`,
    { pageSize: 1 },
    { optional: true },
  ).catch(() => null);
  return { title: author?.name || 'Author' };
}

export default async function Author({ params, searchParams }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const filters = readFilters(await searchParams);
  const { page } = filters;
  let data;
  try {
    data = await getOpen(`/authors/${id}/items`, { page }, { optional: true });
  } catch (error) {
    return (
      <>
        <PageHeading title="Author" />
        <ResourceError error={error} />
      </>
    );
  }
  if (!data) notFound();
  return (
    <>
      <PageHeading
        title={data.name}
        description={`${formatNumber(data.total)} ${data.total === 1 ? 'publication' : 'publications'} in the AIS Basket`}
      />
      {workbenchEnabled() && (
        <div className="workbench-actions">
          <Button variant="outlined" href={workbenchURL(`/authors/${id}`)}>
            Author profile &amp; collaborators
          </Button>
        </div>
      )}
      <ArticleList items={data.items} empty="No publications on this page." />
      <PageLinks path={`/authors/${id}`} page={data.page} totalPages={data.totalPages} />
    </>
  );
}
