import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import { JOURNAL_META } from '../../src/services/journalMeta.js';

export function LibraryFilters({ filters }) {
  const { q, journal, year, yearFrom, yearTo } = filters;
  const yearInput = { htmlInput: { inputMode: 'numeric', pattern: '[0-9]{4}', maxLength: 4 } };
  return (
    <form action="/library" className="library-filters" aria-label="Filter articles">
      <TextField size="small" label="Search articles" type="search" name="q" defaultValue={q} />
      <TextField
        size="small"
        label="Journal"
        name="journal"
        select
        defaultValue={journal}
        slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
      >
        <option value="">All Basket journals</option>
        {JOURNAL_META.map(({ name }) => (
          <option key={name}>{name}</option>
        ))}
      </TextField>
      <div className="year-interval">
        <TextField
          size="small"
          label="From year"
          name="yearFrom"
          defaultValue={year || yearFrom}
          slotProps={yearInput}
        />
        <TextField
          size="small"
          label="To year"
          name="yearTo"
          defaultValue={year || yearTo}
          slotProps={yearInput}
        />
      </div>
      <Button variant="contained" type="submit">
        Apply filters
      </Button>
      <Button href="/library">Reset filters</Button>
    </form>
  );
}
