import { resolve } from 'node:path';
import { bootstrap, onShutdown } from './bootstrap.ts';
import { Worker } from './pipeline/worker.ts';
import { buildServer } from './server.ts';

const { ctx, root } = await bootstrap();
const app = await buildServer(ctx, { webRoot: resolve(root, 'apps/web/dist') });
// The embedded database belongs to one process, so the worker has to run here too.
const worker = ctx.config.RUN_WORKER_IN_API || ctx.db.embedded ? new Worker(ctx) : null;
worker?.start();
await app.listen({ port: ctx.config.PORT, host: ctx.config.HOST });

onShutdown(async () => {
  await app.close();
  await worker?.stop();
  await ctx.db.close();
});
