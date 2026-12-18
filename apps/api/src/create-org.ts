// Creates an organization and its first administrator from the command line. Public sign-up is
// always off in production, so this is how a new deployment gets its first organization.
import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AppContext } from './context.ts';
import * as t from './db/schema.ts';
import { AppError, conflict } from './errors.ts';
import { createOrganization, newAccountSchema } from './services/auth.ts';

/** The password comes from here or from a prompt, never from the command line. */
export const PASSWORD_ENV = 'CREATE_ORG_PASSWORD';

export const USAGE = `Usage: npm run create-org -w @kenyx/api -- --org "Organization" --email admin@example.com --name "Admin name"
The password (at least 10 characters) is asked for, or read from ${PASSWORD_ENV}, or from the first line of piped input.`;

export interface CreateOrgArgs {
  org: string;
  email: string;
  name: string;
}

/** A mistake in the arguments: the whole message, usage included, is shown. */
export class UsageError extends Error {}

/** Reads --org, --email and --name. Errors never repeat what was typed, which may be a password. */
export function parseCreateOrgArgs(argv: string[]): CreateOrgArgs | 'help' {
  if (argv.some((a) => /^-(-password|p)(=|$)/i.test(a))) {
    throw new UsageError(
      `Never put the password on the command line. Leave it out to be asked, or set ${PASSWORD_ENV}.\n${USAGE}`,
    );
  }
  let values: Partial<CreateOrgArgs> & { help?: boolean };
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        org: { type: 'string' },
        email: { type: 'string' },
        name: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
      strict: true,
      allowPositionals: false,
    }));
  } catch {
    throw new UsageError(`Unexpected arguments.\n${USAGE}`);
  }
  if (values.help) return 'help';
  const missing = (['org', 'email', 'name'] as const).filter((k) => !values[k]?.trim());
  if (missing.length) throw new UsageError(`Missing ${missing.map((k) => `--${k}`).join(', ')}.\n${USAGE}`);
  return { org: values.org!, email: values.email!, name: values.name! };
}

/** Creates the organization and its administrator, unless the organization or the email exists. */
export async function createOrgCommand(
  ctx: Pick<AppContext, 'db'>,
  input: CreateOrgArgs & { password: string },
): Promise<{ tenantId: string; userId: string; organization: string; email: string }> {
  const account = newAccountSchema.parse({
    organization: input.org,
    name: input.name,
    email: input.email,
    password: input.password,
  });
  const [same] = await ctx.db.system
    .select({ id: t.tenants.id })
    .from(t.tenants)
    .where(sql`lower(${t.tenants.name}) = lower(${account.organization})`);
  if (same) throw conflict('ORGANIZATION_EXISTS', 'An organization with this name already exists.');
  const ids = await createOrganization(ctx, account, 'cli');
  return { ...ids, organization: account.organization, email: account.email };
}

/** A message for the terminal: field names and reasons, never the values. */
export function errorMessage(err: unknown): string {
  if (err instanceof z.ZodError) {
    return err.issues
      .map((i) => `${i.path.join('.') === 'organization' ? 'org' : i.path.join('.')}: ${i.message}`)
      .join('\n');
  }
  if (err instanceof AppError || err instanceof UsageError) return err.message;
  // A failed query lists its parameters (the password hash among them) after the first line.
  if (err instanceof Error) return err.message.split('\n')[0] ?? 'Something went wrong.';
  return 'Something went wrong.';
}

interface Terminal {
  stdin: NodeJS.ReadStream;
  stdout: NodeJS.WriteStream;
}

/** Asks without showing what is typed. */
function askHidden({ stdin, stdout }: Terminal, question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    stdout.write(question);
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.resume();
    let value = '';
    const finish = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      stdout.write('\n');
    };
    const onData = (chunk: string) => {
      for (const c of chunk) {
        if (c === '\r' || c === '\n') {
          finish();
          return resolve(value);
        }
        if (c === '\u0003' || c === '\u0004') {
          finish();
          return reject(new Error('Cancelled.'));
        }
        if (c === '\u007f' || c === '\b') value = value.slice(0, -1);
        else value += c;
      }
    };
    stdin.on('data', onData);
  });
}

/** From PASSWORD_ENV, a hidden prompt (asked twice), or the first line of piped input. */
export async function readPassword(
  env: Record<string, string | undefined>,
  terminal: Terminal = { stdin: process.stdin, stdout: process.stdout },
): Promise<string> {
  const fromEnv = env[PASSWORD_ENV];
  if (fromEnv) return fromEnv;
  const { stdin } = terminal;
  if (stdin.isTTY) {
    const first = await askHidden(terminal, 'Password for the administrator (at least 10 characters): ');
    const again = await askHidden(terminal, 'Password again: ');
    if (first !== again) throw new Error('The passwords are not the same.');
    return first;
  }
  let piped = '';
  for await (const chunk of stdin) piped += String(chunk);
  return piped.split(/\r?\n/)[0] ?? '';
}
