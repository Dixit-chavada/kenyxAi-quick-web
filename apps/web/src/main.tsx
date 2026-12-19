import '@fontsource-variable/anek-latin/standard.css';
import '@fontsource-variable/anek-gujarati';
import '@fontsource-variable/anek-devanagari';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App.tsx';
import { GLOW } from './lib/glow.ts';
import { restoreCache } from './lib/persist.ts';
import { createQueryClient } from './lib/queryClient.ts';
import { markEntry, markRestored } from './lib/restore.ts';
import './styles.css';
import './settings.css';
import './restore.css';

const client = createQueryClient();
// What this tab had fetched before Chrome discarded it (or before a reload): drawn at once, refreshed
// quietly. Shown only once the server says the same account is signed in (App.tsx).
restoreCache(client);
markRestored();
markEntry();

document.documentElement.classList.toggle('glow', GLOW);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
