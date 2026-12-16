import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = 'http://127.0.0.1:8080';

export default defineConfig({
  plugins: [react()],
  // Inlined data: URLs would be refused by the content security policy.
  build: { assetsInlineLimit: 0 },
  server: {
    port: 3000,
    strictPort: true,
    // Links sent to owners are /s/<token>; a plain '/s' prefix would also catch app pages like /settings.
    proxy: { '/api': { target: api, ws: true }, '/sites': api, '/site-assets': api, '^/s/': api },
  },
});
