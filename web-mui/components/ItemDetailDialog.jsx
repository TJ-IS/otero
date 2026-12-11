import Box from '@mui/material/Box';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/contexts/AuthContext';
import { useIsMobile } from '@/hooks/useMediaQuery';

/**
 * Centered modal for inspecting an item. Deliberately a fixed rectangle rather
 * than a right-hand drawer so it never crops the table behind it.
 */
export function ItemDetailDialog({ open, onClose, children }) {
  const { t } = useTranslation(['library', 'common']);
  const { canEdit } = useAuth();
  const isMobile = useIsMobile();
  const compact = !canEdit;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullScreen={!compact && isMobile}
      fullWidth
      maxWidth={false}
      aria-describedby={undefined}
      slotProps={{
        paper: {
          sx: {
            position: 'relative',
            overflow: 'hidden',
            m: compact ? 1.5 : 2,
            width: compact
              ? { xs: 'calc(100vw - 1.5rem)', sm: 'min(40rem, calc(100vw - 2rem))' }
              : { xs: '100%', sm: 'min(1040px, calc(100vw - 4rem))' },
            maxHeight: compact
              ? 'min(88dvh, 56rem)'
              : { xs: 'none', sm: 'min(780px, calc(100dvh - 6rem))' },
            height: compact ? 'auto' : { xs: '100dvh', sm: 'min(780px, calc(100dvh - 6rem))' },
            bgcolor: compact ? 'background.paper' : 'background.default',
            backgroundImage: 'none',
            border: compact || !isMobile ? 1 : 0,
            borderColor: 'divider',
            borderRadius: compact || !isMobile ? 1 : 0,
            boxShadow: 24,
          },
        },
      }}
    >
      <DialogTitle sx={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden' }}>
        {t('itemDetail')}
      </DialogTitle>
      <IconButton
        aria-label={t('common:close')}
        onClick={onClose}
        size="small"
        sx={{ position: 'absolute', right: 10, top: 10, zIndex: 10 }}
      >
        <X className="size-4" />
      </IconButton>
      <Box
        sx={{
          display: 'flex',
          minHeight: 0,
          flex: 1,
          flexDirection: 'column',
          overflow: compact ? 'hidden' : 'visible',
        }}
      >
        {children}
      </Box>
    </Dialog>
  );
}
