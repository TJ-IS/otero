'use client';

import CssBaseline from '@mui/material/CssBaseline';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import { AppRouterCacheProvider } from '@mui/material-nextjs/v15-appRouter';

const theme = createTheme({
  palette: {
    primary: { main: '#285344', contrastText: '#fffdf6' },
    background: { default: '#f6f5ee', paper: '#fffdf7' },
    text: { primary: '#1d2c25', secondary: '#55645a' },
    divider: '#d9ded2',
  },
  shape: { borderRadius: 7 },
  typography: {
    fontFamily: '"Geist Variable", system-ui, sans-serif',
    h1: { fontFamily: '"Instrument Serif", Georgia, serif', fontWeight: 400, lineHeight: 0.98 },
    h2: { fontSize: '1.65rem', fontWeight: 580, letterSpacing: '-0.035em', lineHeight: 1.12 },
    h3: { fontSize: '1.15rem', fontWeight: 620, lineHeight: 1.35 },
    button: { textTransform: 'none', fontWeight: 610 },
  },
  components: {
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiLink: { defaultProps: { underline: 'hover' } },
  },
});

export function Theme({ children }) {
  return (
    <AppRouterCacheProvider>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </ThemeProvider>
    </AppRouterCacheProvider>
  );
}
