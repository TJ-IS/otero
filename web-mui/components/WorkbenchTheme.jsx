import { useMemo } from 'react';
import { createTheme, StyledEngineProvider, ThemeProvider } from '@mui/material/styles';
import { useTheme } from 'next-themes';

export function WorkbenchTheme({ children }) {
  const { resolvedTheme } = useTheme();
  const mode = resolvedTheme === 'dark' ? 'dark' : 'light';
  const theme = useMemo(
    () =>
      createTheme({
        palette: {
          mode,
          primary: { main: mode === 'dark' ? '#a3c6b3' : '#285344' },
          background:
            mode === 'dark'
              ? { default: '#1c2822', paper: '#26352d' }
              : { default: '#f6f5ee', paper: '#fffdf7' },
        },
        shape: { borderRadius: 6 },
        typography: {
          fontFamily: '"IBM Plex Sans", system-ui, sans-serif',
          button: { textTransform: 'none', fontWeight: 600 },
        },
        components: { MuiButton: { defaultProps: { disableElevation: true } } },
      }),
    [mode],
  );
  return (
    <StyledEngineProvider injectFirst>
      <ThemeProvider theme={theme}>{children}</ThemeProvider>
    </StyledEngineProvider>
  );
}
