import Skeleton from '@mui/material/Skeleton';

export default function Loading() {
  return (
    <div aria-label="Loading the library" aria-busy="true" className="loading-state">
      <Skeleton variant="text" width="40%" height={90} />
      <Skeleton variant="rounded" height={80} />
      <Skeleton variant="rounded" height={80} />
    </div>
  );
}
