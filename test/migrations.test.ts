import path from 'node:path';

import pg from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runMigrations } from '../src/shared/db/migrations.ts';
import { migrationsDir } from '../src/shared/paths.ts';
import { createScratchDatabase, type ScratchDatabase } from './helpers.ts';

const fixtureMigrations = path.join(import.meta.dirname, 'fixtures', 'migrations');

async function columnsOf(databaseUrl: string, table: string): Promise<string[]> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const result = await client.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema = 'public' and table_name = $1 order by ordinal_position`,
      [table],
    );
    return result.rows.map((row) => row.column_name);
  } finally {
    await client.end();
  }
}

describe('runMigrations', () => {
  let scratch: ScratchDatabase;

  beforeEach(async () => {
    scratch = await createScratchDatabase();
  });

  afterEach(async () => {
    await scratch.drop();
  });

  it('applies every pending migration in order', async () => {
    const result = await runMigrations({ databaseUrl: scratch.url, migrationsFolder: fixtureMigrations });
    expect(result).toEqual({ applied: 2, total: 2 });
    expect(await columnsOf(scratch.url, 'widgets')).toEqual(['id', 'created_at', 'label']);
  });

  it('does nothing on a second run', async () => {
    await runMigrations({ databaseUrl: scratch.url, migrationsFolder: fixtureMigrations });
    const again = await runMigrations({ databaseUrl: scratch.url, migrationsFolder: fixtureMigrations });
    expect(again).toEqual({ applied: 0, total: 2 });
  });

  it('applies each migration once when two runs start together', async () => {
    const results = await Promise.all([
      runMigrations({ databaseUrl: scratch.url, migrationsFolder: fixtureMigrations }),
      runMigrations({ databaseUrl: scratch.url, migrationsFolder: fixtureMigrations }),
    ]);
    expect(results.map((result) => result.applied).sort()).toEqual([0, 2]);
    expect(results.map((result) => result.total)).toEqual([2, 2]);
  });

  it('fails when the migrations folder is missing, instead of reporting success', async () => {
    await expect(
      runMigrations({ databaseUrl: scratch.url, migrationsFolder: path.join(fixtureMigrations, 'missing') }),
    ).rejects.toThrow();
  });

  it("runs the repository's own migrations on an empty database", async () => {
    const first = await runMigrations({ databaseUrl: scratch.url, migrationsFolder: migrationsDir });
    expect(first.applied).toBe(first.total);
    const second = await runMigrations({ databaseUrl: scratch.url, migrationsFolder: migrationsDir });
    expect(second).toEqual({ applied: 0, total: first.total });
  });
});
