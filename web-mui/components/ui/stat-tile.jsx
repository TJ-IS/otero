import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

import { cn } from '@/lib/utils';

export function StatTile({ icon, label, value, sub, valueTitle, mono, tone, className }) {
  return (
    <Box className={cn('min-w-0 border-t border-border py-3', className)}>
      <Box className="flex items-start gap-2">
        {icon ? (
          <Box
            component="span"
            className={cn('mt-0.5 shrink-0', tone === 'warning' ? 'text-warning' : 'text-brand')}
          >
            {icon}
          </Box>
        ) : null}
        <Box className="min-w-0 flex-1">
          <Typography
            component="p"
            className="truncate text-xs text-muted-foreground"
            sx={{ m: 0 }}
          >
            {label}
          </Typography>
          <Typography
            component="p"
            className={cn(
              'mt-1 truncate leading-tight tabular-nums',
              mono ? 'font-mono text-sm font-semibold' : 'font-display text-2xl font-semibold',
            )}
            title={valueTitle ?? (value != null ? String(value) : undefined)}
            sx={{ m: 0 }}
          >
            {value}
          </Typography>
          <Typography
            component="p"
            className="truncate text-xs leading-4 text-muted-foreground"
            sx={{ m: 0 }}
          >
            {sub || '\u00A0'}
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}
