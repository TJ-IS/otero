import Button from '@mui/material/Button';
import { PageHeading } from '../components/catalog';

export default function NotFound() {
  return (
    <>
      <PageHeading
        title="Page not found"
        description="The requested page isn’t available in the library."
      />
      <Button href="/library" variant="contained">
        Browse the library
      </Button>
    </>
  );
}
