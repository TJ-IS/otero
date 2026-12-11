import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';

export function ChartTooltip({ active, payload, label, formatter, yearLabel, sort }) {
  if (!active || !payload?.length) return null;

  const items = sort ? [...payload].sort((a, b) => (b.value ?? 0) - (a.value ?? 0)) : payload;
  const heading = yearLabel ? yearLabel(label) : label;

  return (
    <Paper
      variant="outlined"
      className="max-h-72 overflow-y-auto rounded-sm border-border px-3 py-2 text-xs shadow-sm"
      sx={{
        maxHeight: 288,
        overflowY: 'auto',
        borderColor: 'divider',
        borderRadius: 0.5,
        bgcolor: 'background.paper',
        px: 1.5,
        py: 1,
        fontSize: '0.75rem',
        boxShadow: 1,
        backgroundImage: 'none',
      }}
    >
      {heading != null && heading !== '' ? (
        <Typography
          component="div"
          className="mb-1 font-medium text-popover-foreground"
          sx={{ mb: 0.5, fontWeight: 600, color: 'text.primary' }}
        >
          {heading}
        </Typography>
      ) : null}
      {items.map((entry, index) => (
        <Box
          key={index}
          className="flex items-center gap-1.5 text-muted-foreground"
          sx={{ display: 'flex', alignItems: 'center', gap: 0.75, color: 'text.secondary' }}
        >
          <Box
            component="span"
            className="inline-block size-2 shrink-0 rounded-full"
            sx={{
              display: 'inline-block',
              width: 8,
              height: 8,
              flexShrink: 0,
              borderRadius: '50%',
              bgcolor: entry.color || entry.fill || 'text.disabled',
            }}
          />
          <Box component="span" className="min-w-0 truncate" sx={{ minWidth: 0 }}>
            {entry.name || entry.payload?.label || entry.dataKey}
          </Box>
          <Box
            component="span"
            className="ml-auto tabular-nums"
            sx={{ ml: 'auto', fontVariantNumeric: 'tabular-nums' }}
          >
            {formatter ? formatter(entry.value) : entry.value}
          </Box>
        </Box>
      ))}
    </Paper>
  );
}
