import { bootstrap, onShutdown } from './bootstrap.ts';
import { Worker } from './pipeline/worker.ts';

const { ctx } = await bootstrap();
if (ctx.db.embedded) {
  throw new Error(
    'A separate worker needs DATABASE_URL. With the embedded database the API runs the worker.',
  );
}
const worker = new Worker(ctx);
worker.start();
ctx.log.info({}, 'worker started');

onShutdown(async () => {
  await worker.stop();
  await ctx.db.close();
});
