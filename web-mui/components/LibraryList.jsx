'use client';

import { memo, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { alpha } from '@mui/material/styles';
import { useInfiniteItems } from '@/hooks/useInfiniteItems';
import { ITEM_TYPE_LABELS, itemTitle, volumeIssuePages, yearOf } from '@/lib/items';
import { highlight } from '@/lib/highlight';
import { AuthorLinks } from '@/components/AuthorLinks';

function ListSkeleton() {
  return (
    <Stack spacing={2} sx={{ py: 2 }}>
      {Array.from({ length: 8 }).map((_, index) => (
        <Box key={index} sx={{ borderBottom: '1px solid', borderColor: 'divider', pb: 2 }}>
          <Skeleton variant="text" width="72%" height={26} />
          <Skeleton variant="text" width="42%" height={20} />
          <Skeleton variant="text" width="58%" height={20} />
        </Box>
      ))}
    </Stack>
  );
}

export const LibraryList = memo(function LibraryList({
  filter,
  version,
  selectedKey,
  onSelect,
  onStatusChange,
}) {
  const { t } = useTranslation(['library', 'common']);
  const { items, total, loading, loadingMore, error, hasMore, loadMore } = useInfiniteItems({
    filter,
    sortField: 'dateModified',
    sortDir: 'desc',
    pageSize: 100,
    version,
  });
  const query = filter?.search || '';
  const showJournal = !filter?.journal;

  useEffect(() => {
    onStatusChange?.({ total: total || 0, loading });
  }, [loading, onStatusChange, total]);

  const emptyMessage = useMemo(
    () =>
      filter?.search || filter?.journal || filter?.collection
        ? t('table.emptyFiltered')
        : t('table.emptyImport'),
    [filter?.collection, filter?.journal, filter?.search, t],
  );

  if (error) {
    return (
      <Alert severity="error" sx={{ my: 2 }}>
        {t('common:loadFailed', { message: error.message })}
      </Alert>
    );
  }

  return (
    <Box sx={{ minHeight: 0, flex: 1, overflowY: 'auto', pb: 4 }}>
      {loading && items.length === 0 ? <ListSkeleton /> : null}
      {!loading && items.length === 0 ? (
        <Typography color="text.secondary" sx={{ py: 5, fontSize: 14 }}>
          {emptyMessage}
        </Typography>
      ) : null}
      <Box>
        {items.map((item) => {
          const title = itemTitle(item);
          const selected = selectedKey === item.key;
          const journal = item.fields?.publicationTitle || '';
          return (
            <Box
              key={item.key}
              data-key={item.key}
              role="button"
              tabIndex={0}
              onClick={() => onSelect(item.key)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onSelect(item.key);
                }
              }}
              sx={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                border: 0,
                borderBottom: '1px solid',
                borderColor: 'divider',
                bgcolor: selected ? alpha('#285344', 0.055) : 'transparent',
                color: 'text.primary',
                px: 0.5,
                py: 2.15,
                cursor: 'pointer',
                font: 'inherit',
                transition: 'background-color 120ms ease',
                '&:hover': { bgcolor: 'action.hover' },
                '&:focus-visible': {
                  outline: '2px solid',
                  outlineColor: 'primary.main',
                  outlineOffset: 2,
                },
              }}
            >
              <Typography
                component="span"
                sx={{
                  display: 'block',
                  fontSize: { xs: 14.5, sm: 15.5 },
                  fontWeight: 560,
                  lineHeight: 1.42,
                  letterSpacing: '-0.012em',
                }}
              >
                {highlight(title, query)}
              </Typography>
              {item.creators?.length ? (
                <Typography
                  component="span"
                  sx={{
                    display: 'block',
                    mt: 0.45,
                    fontSize: 12.5,
                    color: 'text.secondary',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <AuthorLinks creators={item.creators} query={query} />
                </Typography>
              ) : null}
              <Stack
                direction="row"
                spacing={1.15}
                sx={{ mt: 1.05, alignItems: 'center', flexWrap: 'wrap', rowGap: 0.75 }}
              >
                <Typography
                  component="span"
                  sx={{
                    fontSize: 11.5,
                    color: 'text.secondary',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {yearOf(item.fields?.date) || '—'}
                </Typography>
                {showJournal && journal ? (
                  <Typography
                    component="span"
                    sx={{
                      fontSize: 11.5,
                      color: 'text.secondary',
                      maxWidth: { xs: 220, sm: 360 },
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {journal}
                  </Typography>
                ) : null}
                <Typography
                  component="span"
                  sx={{
                    fontSize: 11.5,
                    color: 'text.secondary',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {volumeIssuePages(item.fields) || ''}
                </Typography>
                <Chip
                  size="small"
                  label={ITEM_TYPE_LABELS[item.itemType] || item.itemType}
                  variant="outlined"
                  sx={{ height: 21, fontSize: 10.5, '& .MuiChip-label': { px: 0.9 } }}
                />
              </Stack>
            </Box>
          );
        })}
      </Box>
      {hasMore ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', pt: 2.5 }}>
          <Button size="small" variant="text" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? t('common:loading') : t('search.loadMore')}
          </Button>
        </Box>
      ) : null}
    </Box>
  );
});
