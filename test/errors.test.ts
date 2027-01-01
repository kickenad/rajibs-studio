import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createServer } from '../src/server.ts';
import { createDatabase, type Database } from '../src/shared/db/client.ts';
import { ApiError } from '../src/shared/errors.ts';
import { testConfig } from './helpers.ts';

describe('error responses', () => {
  let db: Database;
  let app: FastifyInstance;
  const logs: string[] = [];

  beforeAll(async () => {
    const config = testConfig({ LOG_LEVEL: 'error' });
    db = createDatabase(config);
    app = await createServer({ config, db, logStream: { write: (line) => logs.push(line) } });

    // Routes that exist only to exercise each error path.
    const typed = app.withTypeProvider<ZodTypeProvider>();
    typed.post(
      '/v1/test/echo',
      { schema: { body: z.object({ model: z.string(), options: z.object({ n: z.number().int() }) }) } },
      async (request) => request.body,
    );
    typed.get('/v1/test/crash', async () => {
      throw new Error('connection string postgres://user:hunter2@db/prod leaked');
    });
    typed.get('/v1/test/refused', async () => {
      throw new ApiError({
        status: 400,
        type: 'invalid_request_error',
        message: 'Streaming is not available yet.',
        code: 'streaming_not_supported',
        param: 'stream',
      });
    });
    typed.get(
      '/v1/test/bad-response',
      { schema: { response: { 200: z.object({ id: z.string() }) } } },
      // @ts-expect-error The handler deliberately breaks its own response schema.
      async () => ({ id: 42 }),
    );
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it('an unknown API route gets a JSON 404', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/nope?key=value' });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: {
        message: 'No route for GET /v1/nope',
        type: 'not_found_error',
        param: null,
        code: 'route_not_found',
      },
    });
  });

  it('a wrong method on a real route gets a JSON 404', async () => {
    const response = await app.inject({ method: 'DELETE', url: '/v1/health' });
    expect(response.statusCode).toBe(404);
    expect(response.json<{ error: { type: string } }>().error.type).toBe('not_found_error');
  });

  it('a body that fails validation gets a 400 naming the field', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/test/echo',
      payload: { model: 'openai/some-model', options: { n: 'three' } },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: {
        message: expect.stringMatching(/^options\.n: /) as string,
        type: 'invalid_request_error',
        param: 'options.n',
        code: 'invalid_request',
      },
    });
  });

  it('malformed JSON gets a 400', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/test/echo',
      headers: { 'content-type': 'application/json' },
      payload: '{"model": ',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: { type: string } }>().error.type).toBe('invalid_request_error');
  });

  it('a body over the size limit gets a 413', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/test/echo',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ model: 'x'.repeat(2 * 1024 * 1024) }),
    });
    expect(response.statusCode).toBe(413);
    expect(response.json<{ error: { type: string } }>().error.type).toBe('invalid_request_error');
  });

  it('an ApiError is sent as written', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/test/refused' });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: {
        message: 'Streaming is not available yet.',
        type: 'invalid_request_error',
        param: 'stream',
        code: 'streaming_not_supported',
      },
    });
  });

  it('an unexpected error gets a generic 500 and the detail goes to the log only', async () => {
    logs.length = 0;
    const response = await app.inject({ method: 'GET', url: '/v1/test/crash' });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      error: {
        message: 'Internal server error',
        type: 'api_error',
        param: null,
        code: 'internal_error',
      },
    });
    expect(response.body).not.toContain('hunter2');
    expect(logs.join('')).toContain('unhandled error');
  });

  it('a handler that breaks its response schema gets a 500, not the bad payload', async () => {
    const response = await app.inject({ method: 'GET', url: '/v1/test/bad-response' });
    expect(response.statusCode).toBe(500);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('internal_error');
  });
});
