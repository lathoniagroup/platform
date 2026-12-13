import type { ReactNode } from 'react';
import { MediaQueryProvider, ThemeProvider } from '@coinbase/cds-web/system';
import { PortalProvider } from '@coinbase/cds-web/overlays';
import { defaultTheme } from '@coinbase/cds-web/themes/defaultTheme';

/** Everything Coinbase Design System components need around them. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <MediaQueryProvider>
      <ThemeProvider theme={defaultTheme} activeColorScheme="light">
        <PortalProvider>{children}</PortalProvider>
      </ThemeProvider>
    </MediaQueryProvider>
  );
}
