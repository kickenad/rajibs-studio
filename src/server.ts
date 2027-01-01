import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';

import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';

import { healthRoutes } from './observability/health.ts';
import type { Config } from './shared/config.ts';
import type { Database } from './shared/db/client.ts';
import { errorBody, registerErrorHandling } from './shared/errors.ts';
import { loggerOptions } from './shared/logger.ts';

export interface ServerDeps {
  readonly config: Config;
  readonly db: Database;
  readonly isShuttingDown?: () => boolean;
  /** Directory holding the built dashboard. The dashboard is not served when it has no index.html. */
  readonly webRoot?: string;
  /** Where log lines go. Defaults to stdout. */
  readonly logStream?: { write(line: string): void };
}

function isApiPath(url: string): boolean {
  return url === '/v1' || url.startsWith('/v1/') || url.startsWith('/v1?') || url.startsWith('/health/');
}

function wantsHtml(request: FastifyRequest): boolean {
  return request.method === 'GET' && (request.headers.accept ?? '').includes('text/html');
}

export async function createServer(deps: ServerDeps): Promise<FastifyInstance> {
  const { config, db } = deps;

  const app = Fastify({
    logger: {
      ...loggerOptions(config),
      ...(deps.logStream ? { stream: deps.logStream } : {}),
    },
    // Ids are always ours, so a caller cannot forge one into the logs.
    requestIdHeader: false,
    genReqId: () => randomUUID(),
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerErrorHandling(app);

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });

  await app.register(healthRoutes, {
    db,
    gitCommit: config.gitCommit,
    isShuttingDown: deps.isShuttingDown ?? (() => false),
  });

  const webRoot = deps.webRoot;
  const serveDashboard = webRoot !== undefined && existsSync(path.join(webRoot, 'index.html'));
  if (serveDashboard) {
    await app.register(fastifyStatic, {
      root: webRoot,
      cacheControl: false,
      setHeaders: (reply, filePath) => {
        // Vite puts content-hashed files in assets/. Everything else must be revalidated.
        const hashed = filePath.startsWith(path.join(webRoot, 'assets') + path.sep);
        void reply.header(
          'cache-control',
          hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
      },
    });
  }

  app.setNotFoundHandler((request, reply) => {
    // Client-side routes resolve to the dashboard. API paths always answer in JSON.
    if (serveDashboard && wantsHtml(request) && !isApiPath(request.url)) {
      return reply.sendFile('index.html');
    }
    return reply
      .status(404)
      .send(errorBody('not_found_error', `No route for ${request.method} ${request.url.split('?')[0] ?? ''}`, 'route_not_found'));
  });

  return app;
}
