'use client';

import Link from 'next/link';
import Box from '@mui/material/Box';
import Container from '@mui/material/Container';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useLocale } from '@/components/locale-context';

export function AppFooter() {
  const { t } = useTranslation(['common', 'docs']);
  const locale = useLocale();
  return (
    <Box component="footer" sx={{ borderTop: '1px solid', borderColor: 'divider', mt: 'auto' }}>
      <Container
        maxWidth={false}
        sx={{
          maxWidth: 1320,
          minHeight: 96,
          px: { xs: 2, sm: 3, lg: 4 },
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          flexWrap: 'wrap',
          color: 'text.secondary',
        }}
      >
        <Typography
          component={Link}
          href={`/${locale}`}
          sx={{
            color: 'text.primary',
            textDecoration: 'none',
            fontFamily: '"Instrument Serif", Georgia, serif',
            fontSize: '1.65rem',
            mr: 1,
          }}
        >
          Otero
        </Typography>
        <Typography variant="caption">AIS Senior Scholars’ Basket of Journals</Typography>
        <Stack direction="row" spacing={2.25} sx={{ ml: { sm: 'auto' } }}>
          <Typography
            component={Link}
            href={`/${locale}/docs/api`}
            variant="caption"
            sx={{
              color: 'text.secondary',
              textDecoration: 'none',
              '&:hover': { color: 'text.primary' },
            }}
          >
            {t('nav.openApi')}
          </Typography>
          <Typography
            component={Link}
            href={`/${locale}/docs/agents`}
            variant="caption"
            sx={{
              color: 'text.secondary',
              textDecoration: 'none',
              '&:hover': { color: 'text.primary' },
            }}
          >
            {t('docs:nav.agents')}
          </Typography>
        </Stack>
      </Container>
    </Box>
  );
}
