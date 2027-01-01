import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

// Arbitrary constant. Two deploys that start together take turns instead of racing.
const MIGRATION_LOCK_ID = 7_261_904_113;

export interface MigrationResult {
  /** How many migrations this run applied. */
  readonly applied: number;
  /** How many migrations the database has applied in total. */
  readonly total: number;
}

export interface MigrationOptions {
  readonly databaseUrl: string;
  readonly migrationsFolder: string;
}

async function countApplied(client: pg.Client): Promise<number> {
  const exists = await client.query<{ name: string | null }>(
    `select to_regclass('drizzle.__drizzle_migrations')::text as name`,
  );
  if (!exists.rows[0]?.name) return 0;
  const count = await client.query<{ count: string }>(
    'select count(*)::text as count from drizzle.__drizzle_migrations',
  );
  return Number(count.rows[0]?.count ?? 0);
}

export async function runMigrations(options: MigrationOptions): Promise<MigrationResult> {
  const client = new pg.Client({
    connectionString: options.databaseUrl,
    application_name: 'ai-stack-studio-migrate',
  });
  await client.connect();
  try {
    // Session-level lock: released when this connection ends, even if the run fails.
    await client.query('select pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
    const before = await countApplied(client);
    await migrate(drizzle(client), { migrationsFolder: options.migrationsFolder });
    const total = await countApplied(client);
    return { applied: total - before, total };
  } finally {
    await client.end();
  }
}
