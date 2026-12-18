// npm run create-org -w @kenyx/api -- --org "Organization" --email admin@example.com --name "Admin name"
// The password is asked for (or read from CREATE_ORG_PASSWORD); it is never an argument or logged.
import { resolve } from 'node:path';
import { loadConfig, loadEnvFile } from './config.ts';
import { createOrgCommand, errorMessage, parseCreateOrgArgs, readPassword, USAGE } from './create-org.ts';
import { Database } from './db/index.ts';

async function main(): Promise<number> {
  const args = parseCreateOrgArgs(process.argv.slice(2));
  if (args === 'help') {
    console.log(USAGE);
    return 0;
  }
  const root = loadEnvFile();
  const config = loadConfig(process.env);
  const password = await readPassword(process.env);
  if (!config.DATABASE_URL) {
    console.log('Embedded database: stop the API server first, it holds the database while it runs.');
  }
  const db = await Database.open(config.DATABASE_URL, resolve(root, config.DATA_DIR, 'db'));
  try {
    await db.migrate();
    const created = await createOrgCommand({ db }, { ...args, password });
    console.log(
      `Created the organization "${created.organization}" with the administrator ${created.email}. ` +
        `Sign in at ${config.APP_BASE_URL}, then add everyone else in Admin > Team.`,
    );
    return 0;
  } finally {
    await db.close();
  }
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(errorMessage(err));
    process.exit(1);
  },
);
