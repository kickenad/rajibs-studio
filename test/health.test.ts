import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createServer } from '../src/server.ts';
import { createDatabase, type Database } from '../src/shared/db/client.ts';
import { testConfig, UNREACHABLE_DATABASE_URL } from './helpers.ts';

describe('with the database up', () => {
  let db: Database;
  let app: FastifyInstance;
  let shuttingDown = false;

  beforeAll(async () => {
    const config = testConfig({ GIT_COMMIT: 'abc1234' });
    db = createDatabase(config);
    app = await createServer({ config, db, isShuttingDown: () => shuttingDown });
  });

  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it('GET /v1/health reports ok, the commit and the database latency', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/health' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/^application\/json/);
    const body = response.json<{ checks: { database: { latency_ms: number } } }>();
    expect(body).toEqual({
      status: 'ok',
      commit: 'abc1234',
      checks: { database: { status: 'ok', latency_ms: expect.any(Number) as number } },
    });
    expect(body.checks.database.latency_ms).toBeGreaterThanOrEqual(0);
  });

  it('gives every response its own request id', async () => {
    const first = await app.inject({ method: 'GET', url: '/v1/health' });
    const second = await app.inject({
      method: 'GET',
      url: '/v1/health',
      headers: { 'x-request-id': 'chosen-by-caller', 'request-id': 'chosen-by-caller' },
    });
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    expect(first.headers['x-request-id']).toMatch(uuid);
    expect(second.headers['x-request-id']).toMatch(uuid);
    expect(second.headers['x-request-id']).not.toBe(first.headers['x-request-id']);
  });

  it('GET /health/live answers without touching the database', async () => {
    const response = await app.inject({ method: 'GET', url: '/health/live' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('GET /health/ready is ok until shutdown starts, then 503', async () => {
    const before = await app.inject({ method: 'GET', url: '/health/ready' });
    expect(before.statusCode).toBe(200);
    expect(before.json()).toEqual({ status: 'ok' });

    shuttingDown = true;
    try {
      const during = await app.inject({ method: 'GET', url: '/health/ready' });
      expect(during.statusCode).toBe(503);
      expect(during.json()).toEqual({ status: 'unavailable' });
    } finally {
      shuttingDown = false;
    }
  });
});

describe('with the database unreachable', () => {
  let db: Database;
  let app: FastifyInstance;
  const logs: string[] = [];

  beforeAll(async () => {
    const config = testConfig({ DATABASE_URL: UNREACHABLE_DATABASE_URL, LOG_LEVEL: 'warn' });
    db = createDatabase(config);
    app = await createServer({ config, db, logStream: { write: (line) => logs.push(line) } });
  });

  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it('GET /v1/health answers 503 and says which check failed, without the reason', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/health' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      status: 'unavailable',
      commit: 'unknown',
      checks: { database: { status: 'error', latency_ms: null } },
    });
    expect(response.body).not.toMatch(/ECONNREFUSED|127\.0\.0\.1/);
  });

  it('logs the reason for the failed check', () => {
    expect(logs.join('')).toMatch(/database health check failed/);
    expect(logs.join('')).toMatch(/ECONNREFUSED/);
  });

  it('GET /health/ready answers 503', async () => {
    const response = await app.inject({ method: 'GET', url: '/health/ready' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'unavailable' });
  });

  it('GET /health/live still answers 200', async () => {
    const response = await app.inject({ method: 'GET', url: '/health/live' });
    expect(response.statusCode).toBe(200);
  });
});
