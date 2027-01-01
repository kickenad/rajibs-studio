import { describe, expect, it } from 'vitest';

import { ConfigError, loadConfig } from '../src/shared/config.ts';

const DATABASE_URL = 'postgres://user:s3cret-password@db.internal:5432/studio';

describe('loadConfig', () => {
  it('applies defaults when only the database URL is set', () => {
    expect(loadConfig({ DATABASE_URL })).toEqual({
      env: 'development',
      host: '0.0.0.0',
      port: 8080,
      logLevel: 'info',
      databaseUrl: DATABASE_URL,
      databasePoolMax: 10,
      shutdownTimeoutMs: 8000,
      gitCommit: 'unknown',
    });
  });

  it('reads and converts every variable', () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: '3000',
      LOG_LEVEL: 'warn',
      DATABASE_URL,
      DATABASE_POOL_MAX: '25',
      SHUTDOWN_TIMEOUT_MS: '5000',
      GIT_COMMIT: 'abc1234',
    });
    expect(config).toEqual({
      env: 'production',
      host: '127.0.0.1',
      port: 3000,
      logLevel: 'warn',
      databaseUrl: DATABASE_URL,
      databasePoolMax: 25,
      shutdownTimeoutMs: 5000,
      gitCommit: 'abc1234',
    });
  });

  it('treats an empty value as not set', () => {
    expect(loadConfig({ DATABASE_URL, PORT: '', LOG_LEVEL: '' })).toMatchObject({
      port: 8080,
      logLevel: 'info',
    });
  });

  it('accepts a Cloud SQL socket URL, which has no host', () => {
    const socketUrl = 'postgresql://user:pw@/studio?host=/cloudsql/project:region:instance';
    expect(loadConfig({ DATABASE_URL: socketUrl }).databaseUrl).toBe(socketUrl);
  });

  it('refuses to start without a database URL', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({})).toThrow(/DATABASE_URL is required/);
  });

  it('names every invalid variable', () => {
    const load = () => loadConfig({ DATABASE_URL: 'mysql://db', PORT: '70000', LOG_LEVEL: 'loud' });
    expect(load).toThrow(/DATABASE_URL must start with postgres/);
    expect(load).toThrow(/PORT /);
    expect(load).toThrow(/LOG_LEVEL /);
  });

  it('never repeats a value in the error, because values can be secrets', () => {
    let message = '';
    try {
      loadConfig({ DATABASE_URL: 'mysql://user:s3cret-password@db/studio', PORT: 'not-a-port' });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain('s3cret-password');
    expect(message).not.toContain('not-a-port');
  });
});
