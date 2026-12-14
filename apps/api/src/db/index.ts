import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import { drizzle as drizzleLite, type PgliteDatabase } from 'drizzle-orm/pglite';
import { migrate as migrateLite } from 'drizzle-orm/pglite/migrator';
import pg from 'pg';
import * as schema from './schema.ts';

export type Db = PgliteDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const TENANT_ROLE = 'kenyx_tenant';

export class Database {
  private constructor(
    /** Unrestricted handle. Only for login, the job queue, retention and published-site lookup. */
    readonly system: Db,
    readonly embedded: boolean,
    private readonly runMigrations: () => Promise<void>,
    readonly close: () => Promise<void>,
    /** The API and the worker may start together, so only one of them migrates at a time. */
    private readonly exclusively: (work: () => Promise<void>) => Promise<void> = (work) => work(),
  ) {}

  static async open(url: string | undefined, dataDir: string): Promise<Database> {
    const options = { schema, casing: 'snake_case' } as const;
    if (url) {
      const pool = new pg.Pool({ connectionString: url, max: 10 });
      const db = drizzlePg(pool, options);
      return new Database(
        db as unknown as Db,
        false,
        () => migratePg(db, { migrationsFolder: migrationsFolder() }),
        () => pool.end(),
        async (work) => {
          const client = await pool.connect();
          try {
            await client.query('select pg_advisory_lock(74120)');
            await work();
          } finally {
            await client.query('select pg_advisory_unlock(74120)').catch(() => undefined);
            client.release();
          }
        },
      );
    }
    if (dataDir !== 'memory://') mkdirSync(dataDir, { recursive: true });
    const client = await PGlite.create(dataDir);
    const db = drizzleLite(client, options);
    return new Database(
      db,
      true,
      () => migrateLite(db, { migrationsFolder: migrationsFolder() }),
      () => client.close(),
    );
  }

  async migrate(): Promise<void> {
    await this.exclusively(async () => {
      await this.runMigrations();
      for (const statement of SECURITY_SQL.split('--split--')) await this.system.execute(sql.raw(statement));
    });
  }

  /**
   * Runs `fn` as a role that PostgreSQL row-level security limits to one tenant.
   * Even a query that forgets its tenant filter cannot see or write another tenant's rows.
   */
  tenant<T>(tenantId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.system.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
      await tx.execute(sql.raw(`set local role ${TENANT_ROLE}`));
      return fn(tx);
    });
  }
}

function migrationsFolder(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [resolve(here, '../../drizzle'), resolve(here, '../drizzle')];
  return candidates.find((p) => existsSync(resolve(p, 'meta/_journal.json'))) ?? candidates[0]!;
}

/**
 * Re-applied after every migration so a new table with a tenant_id column is
 * protected automatically.
 */
const SECURITY_SQL = `
DO $$
DECLARE t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${TENANT_ROLE}') THEN
    CREATE ROLE ${TENANT_ROLE} NOLOGIN;
  END IF;
  EXECUTE format('GRANT ${TENANT_ROLE} TO %I', current_user);
  GRANT USAGE ON SCHEMA public TO ${TENANT_ROLE};

  FOR t IN SELECT c.table_name FROM information_schema.columns c
           JOIN information_schema.tables b USING (table_schema, table_name)
           WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id' AND b.table_type = 'BASE TABLE'
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I TO ${TENANT_ROLE}
      USING (tenant_id = current_setting(''app.tenant_id'')::uuid)
      WITH CHECK (tenant_id = current_setting(''app.tenant_id'')::uuid)', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO ${TENANT_ROLE}', t);
  END LOOP;

  ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS tenant_isolation ON tenants;
  CREATE POLICY tenant_isolation ON tenants TO ${TENANT_ROLE}
    USING (id = current_setting('app.tenant_id')::uuid);
  GRANT SELECT ON tenants TO ${TENANT_ROLE};
  -- Administrators change their organization's settings; nothing else of the row.
  GRANT UPDATE (review_before_generate, updated_at) ON tenants TO ${TENANT_ROLE};

  -- The audit trail is append-only for the application.
  REVOKE UPDATE, DELETE ON audit_logs FROM ${TENANT_ROLE};
END $$;
--split--
-- A submitted transcript can only be purged, never rewritten.
CREATE OR REPLACE FUNCTION protect_submitted_transcript() RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'SUBMITTED' AND NEW.status <> 'PURGED' AND (
       NEW.reviewed_text IS DISTINCT FROM OLD.reviewed_text
    OR NEW.original_text IS DISTINCT FROM OLD.original_text
    OR NEW.submitted_checksum IS DISTINCT FROM OLD.submitted_checksum
    OR NEW.status IS DISTINCT FROM OLD.status) THEN
    RAISE EXCEPTION 'submitted transcripts are immutable';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
--split--
DROP TRIGGER IF EXISTS transcripts_immutable ON transcripts;
--split--
CREATE TRIGGER transcripts_immutable BEFORE UPDATE ON transcripts
  FOR EACH ROW EXECUTE FUNCTION protect_submitted_transcript();
`;
