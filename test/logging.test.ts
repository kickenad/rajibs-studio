import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createServer } from '../src/server.ts';
import { createDatabase, type Database } from '../src/shared/db/client.ts';
import { testConfig } from './helpers.ts';

const SECRET = 'sk-live-do-not-log-me';

describe('logging', () => {
  let db: Database;
  let app: FastifyInstance;
  const lines: string[] = [];

  beforeAll(async () => {
    const config = testConfig({ LOG_LEVEL: 'info' });
    db = createDatabase(config);
    app = await createServer({ config, db, logStream: { write: (line) => lines.push(line) } });
  });

  beforeEach(() => {
    lines.length = 0;
  });

  afterAll(async () => {
    await app.close();
    await db.close();
  });

  const entries = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);

  it('writes one JSON object per line with the fields Cloud Logging reads', async () => {
    await app.inject({ method: 'GET', url: '/v1/health' });
    const completed = entries().find((entry) => entry.message === 'request completed');
    expect(completed).toMatchObject({ severity: 'INFO', level: 'info' });
    expect(completed?.reqId).toEqual(expect.any(String));
  });

  it('does not log request headers, so credentials never reach the log', async () => {
    await app.inject({
      method: 'GET',
      url: '/v1/health',
      headers: { authorization: `Bearer ${SECRET}`, 'x-api-key': SECRET, cookie: `session=${SECRET}` },
    });
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('')).not.toContain(SECRET);
  });

  it('redacts credential headers when code logs a headers object', () => {
    app.log.info(
      {
        headers: { authorization: `Bearer ${SECRET}`, 'x-api-key': SECRET, accept: 'application/json' },
        req: { headers: { cookie: `session=${SECRET}` } },
        res: { headers: { 'set-cookie': `session=${SECRET}` } },
      },
      'outbound call',
    );
    expect(lines.join('')).not.toContain(SECRET);
    expect(entries()[0]).toMatchObject({
      headers: { authorization: '[REDACTED]', 'x-api-key': '[REDACTED]', accept: 'application/json' },
    });
  });

  it('does not log successful probe requests', async () => {
    await app.inject({ method: 'GET', url: '/health/live' });
    await app.inject({ method: 'GET', url: '/health/ready' });
    expect(lines).toEqual([]);
  });
});
