import { randomBytes } from 'node:crypto';

import pg from 'pg';

import { loadConfig, type Config } from '../src/shared/config.ts';

/** Tests run against a real Postgres. CI provides one as a service container. */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://studio:studio@localhost:5432/studio_test';

/** Nothing listens on port 1, so connections are refused straight away. */
export const UNREACHABLE_DATABASE_URL = 'postgres://studio:studio@127.0.0.1:1/studio_test';

export function testConfig(overrides: Record<string, string> = {}): Config {
  return loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: TEST_DATABASE_URL,
    ...overrides,
  });
}

export interface ScratchDatabase {
  readonly url: string;
  drop(): Promise<void>;
}

/** Creates an empty database so a test can run migrations without touching the shared one. */
export async function createScratchDatabase(): Promise<ScratchDatabase> {
  const name = `studio_scratch_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await admin.connect();
  try {
    await admin.query(`create database ${name}`);
  } finally {
    await admin.end();
  }

  const url = new URL(TEST_DATABASE_URL);
  url.pathname = `/${name}`;

  return {
    url: url.toString(),
    async drop() {
      const client = new pg.Client({ connectionString: TEST_DATABASE_URL });
      await client.connect();
      try {
        await client.query(`drop database if exists ${name} with (force)`);
      } finally {
        await client.end();
      }
    },
  };
}
