import '@fontsource-variable/anek-latin/standard.css';
import '@fontsource-variable/anek-gujarati';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App.tsx';
import { ApiError } from './lib/api.ts';
import { GLOW } from './lib/glow.ts';
import './styles.css';
import './settings.css';

const client = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 5000, retry: (n, err) => n < 2 && err instanceof ApiError && err.temporary },
  },
});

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
