'use client';

import CssBaseline from '@mui/material/CssBaseline';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import { AppRouterCacheProvider } from '@mui/material-nextjs/v15-appRouter';

const sans = '"Geist Variable", "Geist", system-ui, -apple-system, sans-serif';
const display = '"Instrument Serif", "Noto Serif SC", Georgia, serif';
const mono = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

const sharedTypography = {
  fontFamily: sans,
  h1: {
    fontFamily: display,
    fontWeight: 400,
    fontSize: 'clamp(3.2rem, 6vw, 5.4rem)',
    lineHeight: 0.98,
    letterSpacing: '-0.025em',
  },
  h2: {
    fontFamily: display,
    fontWeight: 400,
    fontSize: 'clamp(1.8rem, 3vw, 2.5rem)',
    lineHeight: 1.08,
    letterSpacing: '-0.02em',
  },
  h3: { fontSize: '1.15rem', fontWeight: 620, lineHeight: 1.35, letterSpacing: '-0.015em' },
  body1: { lineHeight: 1.65 },
  body2: { lineHeight: 1.6 },
  button: { textTransform: 'none', fontWeight: 610, letterSpacing: 0 },
  overline: { letterSpacing: '0.12em', fontWeight: 680 },
  monospace: { fontFamily: mono },
};

const theme = createTheme({
  cssVariables: { colorSchemeSelector: 'data-mui-color-scheme' },
  colorSchemes: {
    light: {
      palette: {
        primary: { main: '#285344', contrastText: '#fffdf6' },
        secondary: { main: '#6d7f72', contrastText: '#fffdf6' },
        background: { default: '#f6f5ee', paper: '#fffdf7' },
        text: { primary: '#1d2c25', secondary: '#55645a' },
        divider: '#d9ded2',
        success: { main: '#2d6a4f' },
        warning: { main: '#9a6700' },
      },
    },
    dark: {
      palette: {
        primary: { main: '#a8cbb7', contrastText: '#17231d' },
        secondary: { main: '#9fb0a4', contrastText: '#17231d' },
        background: { default: '#1c2822', paper: '#26352d' },
        text: { primary: '#edf2e7', secondary: '#b6c3ba' },
        divider: '#3c4d43',
        success: { main: '#7fc49a' },
        warning: { main: '#e2b86b' },
      },
    },
  },
  shape: { borderRadius: 8 },
  typography: sharedTypography,
  components: {
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiLink: { defaultProps: { underline: 'hover' } },
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiTooltip: { defaultProps: { arrow: true } },
    MuiTextField: { defaultProps: { size: 'small' } },
  },
});

export function Theme({ children }) {
  return (
    <AppRouterCacheProvider>
      <ThemeProvider theme={theme} defaultMode="system">
        <CssBaseline enableColorScheme />
        {children}
      </ThemeProvider>
    </AppRouterCacheProvider>
  );
}
