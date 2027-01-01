import pg from 'pg';

import type { Config } from '../config.ts';

export interface Database {
  readonly pool: pg.Pool;
  /** Rejects if the database does not answer within `timeoutMs`. */
  ping(timeoutMs: number): Promise<void>;
  close(): Promise<void>;
}

export interface DatabaseOptions {
  /** Called when an idle pooled connection fails. Without a listener, pg crashes the process. */
  readonly onIdleError?: (error: Error) => void;
}

export function createDatabase(
  config: Pick<Config, 'databaseUrl' | 'databasePoolMax'>,
  options: DatabaseOptions = {},
): Database {
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    max: config.databasePoolMax,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    application_name: 'ai-stack-studio',
  });
  pool.on('error', (error) => options.onIdleError?.(error));

  return {
    pool,
    async ping(timeoutMs) {
      let timer: NodeJS.Timeout | undefined;
      const deadline = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`database did not answer within ${String(timeoutMs)} ms`));
        }, timeoutMs);
      });
      try {
        await Promise.race([pool.query('select 1'), deadline]);
      } finally {
        clearTimeout(timer);
      }
    },
    async close() {
      await pool.end();
    },
  };
}
