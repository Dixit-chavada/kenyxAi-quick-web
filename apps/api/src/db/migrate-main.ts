import { resolve } from 'node:path';
import { loadConfig, loadEnvFile } from '../config.ts';
import { Database } from './index.ts';

const root = loadEnvFile();
const config = loadConfig(process.env);
const db = await Database.open(config.DATABASE_URL, resolve(root, config.DATA_DIR, 'db'));
await db.migrate();
await db.close();
console.log('Database is up to date.');
