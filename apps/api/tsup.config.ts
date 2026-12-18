import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/main.ts', 'src/worker-main.ts', 'src/db/migrate-main.ts', 'src/create-org-main.ts'],
  format: 'esm',
  target: 'node22',
  clean: true,
  sourcemap: true,
  noExternal: [/^@kenyx\//],
});
