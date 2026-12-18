import { resolve } from 'node:path';
import pino from 'pino';
import { AudioTools } from './audio.ts';
import { loadConfig, loadEnvFile, signupWarning } from './config.ts';
import type { AppContext } from './context.ts';
import { Database } from './db/index.ts';
import { createProviders } from './providers/index.ts';
import { createStorage } from './providers/storage.ts';

/** Builds everything a process needs from the environment. */
export async function bootstrap(): Promise<{ ctx: AppContext; root: string }> {
  const root = loadEnvFile();
  const config = loadConfig(process.env);
  const log = pino({ level: 'info' });
  const ignored = signupWarning(config);
  if (ignored) log.warn(ignored);
  const dataDir = resolve(root, config.DATA_DIR);
  const db = await Database.open(config.DATABASE_URL, resolve(dataDir, 'db'));
  await db.migrate();
  const ctx: AppContext = {
    config,
    db,
    storage: createStorage(config, dataDir),
    providers: createProviders(config),
    audio: AudioTools.create(config.FFMPEG_PATH),
    log,
  };
  for (const [feature, provider] of Object.entries(ctx.providers)) {
    if (provider)
      log.info({ feature, provider: provider.name, model: provider.model }, 'provider configured');
    else log.warn({ feature }, 'provider not configured');
  }
  return { ctx, root };
}

export function onShutdown(close: () => Promise<void>): void {
  let closing = false;
  const handler = () => {
    if (closing) return;
    closing = true;
    close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.on('SIGINT', handler);
  process.on('SIGTERM', handler);
}
