'use client';

import Link from 'next/link';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useLocale } from '@/components/locale-context';

export default function NotFound() {
  const { t } = useTranslation('common');
  const locale = useLocale();
  return (
    <Stack sx={{ flex: 1, alignItems: 'center', justifyContent: 'center', px: 3, py: 10 }}>
      <Typography variant="h1" component="h1" sx={{ fontSize: 'clamp(3rem, 8vw, 5rem)' }}>
        {t('notFound.title')}
      </Typography>
      <Typography color="text.secondary" sx={{ mt: 1.5, textAlign: 'center' }}>
        {t('notFound.body')}
      </Typography>
      <Button component={Link} href={`/${locale}/library`} variant="outlined" sx={{ mt: 3 }}>
        {t('backToLibrary')}
      </Button>
    </Stack>
  );
}
