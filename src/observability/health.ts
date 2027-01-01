import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { Database } from '../shared/db/client.ts';

const PING_TIMEOUT_MS = 2_000;

const healthSchema = z.object({
  status: z.enum(['ok', 'unavailable']),
  commit: z.string(),
  checks: z.object({
    database: z.object({
      status: z.enum(['ok', 'error']),
      latency_ms: z.number().int().nullable(),
    }),
  }),
});

const probeSchema = z.object({ status: z.enum(['ok', 'unavailable']) });

export type HealthResponse = z.infer<typeof healthSchema>;

export interface HealthOptions {
  readonly db: Database;
  readonly gitCommit: string;
  readonly isShuttingDown: () => boolean;
}

export const healthRoutes: FastifyPluginAsyncZod<HealthOptions> = async (app, options) => {
  const { db, gitCommit, isShuttingDown } = options;

  async function checkDatabase(log: { warn: (obj: object, msg: string) => void }) {
    const started = performance.now();
    try {
      await db.ping(PING_TIMEOUT_MS);
      return { status: 'ok' as const, latency_ms: Math.round(performance.now() - started) };
    } catch (err) {
      // The reason stays in the logs. The response only says the check failed.
      log.warn({ err }, 'database health check failed');
      return { status: 'error' as const, latency_ms: null };
    }
  }

  app.get(
    '/v1/health',
    { schema: { response: { 200: healthSchema, 503: healthSchema } } },
    async (request, reply) => {
      const database = await checkDatabase(request.log);
      const healthy = database.status === 'ok';
      return reply.status(healthy ? 200 : 503).send({
        status: healthy ? 'ok' : 'unavailable',
        commit: gitCommit,
        checks: { database },
      });
    },
  );

  // Probe paths avoid a trailing "z": Cloud Run reserves some paths that end in it.
  // Probes run every few seconds, so successful ones are not logged.
  app.get(
    '/health/live',
    { logLevel: 'warn', schema: { response: { 200: probeSchema } } },
    async () => ({ status: 'ok' as const }),
  );

  app.get(
    '/health/ready',
    { logLevel: 'warn', schema: { response: { 200: probeSchema, 503: probeSchema } } },
    async (request, reply) => {
      if (isShuttingDown()) {
        return reply.status(503).send({ status: 'unavailable' });
      }
      const database = await checkDatabase(request.log);
      const ready = database.status === 'ok';
      return reply.status(ready ? 200 : 503).send({ status: ready ? 'ok' : 'unavailable' });
    },
  );
};
