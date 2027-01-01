import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createServer } from '../src/server.ts';
import { createDatabase, type Database } from '../src/shared/db/client.ts';
import { testConfig } from './helpers.ts';

const INDEX_HTML = '<!doctype html><title>dashboard</title><div id="root"></div>';
const HTML = { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' };

describe('serving the built dashboard', () => {
  let webRoot: string;
  let db: Database;
  let app: FastifyInstance;

  beforeAll(async () => {
    webRoot = await mkdtemp(path.join(os.tmpdir(), 'studio-web-'));
    await mkdir(path.join(webRoot, 'assets'));
    await writeFile(path.join(webRoot, 'index.html'), INDEX_HTML);
    await writeFile(path.join(webRoot, 'assets', 'index-abc123.js'), 'console.log("app")');
    await writeFile(path.join(os.tmpdir(), 'studio-outside.txt'), 'outside the web root');

    const config = testConfig();
    db = createDatabase(config);
    app = await createServer({ config, db, webRoot });
  });

  afterAll(async () => {
    await app.close();
    await db.close();
    await rm(webRoot, { recursive: true, force: true });
    await rm(path.join(os.tmpdir(), 'studio-outside.txt'), { force: true });
  });

  it('serves index.html at / and tells browsers to revalidate it', async () => {
    const response = await app.inject({ method: 'GET', url: '/', headers: HTML });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/^text\/html/);
    expect(response.headers['cache-control']).toBe('no-cache');
    expect(response.body).toBe(INDEX_HTML);
  });

  it('serves hashed assets as immutable', async () => {
    const response = await app.inject({ method: 'GET', url: '/assets/index-abc123.js' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/javascript/);
    expect(response.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('serves index.html for a client-side route', async () => {
    const response = await app.inject({ method: 'GET', url: '/projects/123/routes', headers: HTML });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-cache');
    expect(response.body).toBe(INDEX_HTML);
  });

  it('answers a missing asset with 404, not with the page', async () => {
    const response = await app.inject({ method: 'GET', url: '/assets/gone.js', headers: { accept: '*/*' } });
    expect(response.statusCode).toBe(404);
    expect(response.json<{ error: { type: string } }>().error.type).toBe('not_found_error');
  });

  it('keeps unknown API paths in JSON even for a browser', async () => {
    for (const url of ['/v1/nope', '/v1', '/health/nope']) {
      const response = await app.inject({ method: 'GET', url, headers: HTML });
      expect(response.statusCode, url).toBe(404);
      expect(response.headers['content-type'], url).toMatch(/^application\/json/);
    }
  });

  it('still serves the API', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/health', headers: HTML });
    expect(response.statusCode).toBe(200);
    expect(response.json<{ status: string }>().status).toBe('ok');
  });

  it('does not serve files outside the web root', async () => {
    for (const url of ['/../studio-outside.txt', '/%2e%2e/studio-outside.txt', '/assets/../../studio-outside.txt']) {
      const response = await app.inject({ method: 'GET', url });
      expect(response.body, url).not.toContain('outside the web root');
      expect(response.statusCode, url).toBeGreaterThanOrEqual(400);
    }
  });
});

describe('without a built dashboard', () => {
  it('answers / with a JSON 404', async () => {
    const config = testConfig();
    const db = createDatabase(config);
    const app = await createServer({ config, db, webRoot: path.join(os.tmpdir(), 'studio-web-missing') });
    try {
      const response = await app.inject({ method: 'GET', url: '/', headers: HTML });
      expect(response.statusCode).toBe(404);
      expect(response.json<{ error: { code: string } }>().error.code).toBe('route_not_found');
    } finally {
      await app.close();
      await db.close();
    }
  });
});
