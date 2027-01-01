import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
} from 'fastify-type-provider-zod';
import { z } from 'zod';

export type ApiErrorType = 'invalid_request_error' | 'not_found_error' | 'api_error';

/** The error body every endpoint returns, in the shape OpenAI SDKs already parse. */
export const errorResponseSchema = z.object({
  error: z.object({
    message: z.string(),
    type: z.string(),
    param: z.string().nullable(),
    code: z.string().nullable(),
  }),
});

export type ErrorResponse = z.infer<typeof errorResponseSchema>;

export interface ApiErrorOptions {
  readonly status: number;
  readonly type: ApiErrorType;
  readonly message: string;
  readonly code?: string;
  readonly param?: string;
}

/** An error whose message is safe to show to the caller. */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  readonly status: number;
  readonly type: ApiErrorType;
  readonly code: string | null;
  readonly param: string | null;

  constructor(options: ApiErrorOptions) {
    super(options.message);
    this.status = options.status;
    this.type = options.type;
    this.code = options.code ?? null;
    this.param = options.param ?? null;
  }
}

export function errorBody(
  type: ApiErrorType,
  message: string,
  code: string | null = null,
  param: string | null = null,
): ErrorResponse {
  return { error: { message, type, param, code } };
}

function toParam(instancePath: string): string | null {
  const param = instancePath.replace(/^\//, '').replaceAll('/', '.');
  return param === '' ? null : param;
}

function handleError(error: FastifyError, request: FastifyRequest, reply: FastifyReply): void {
  if (error instanceof ApiError) {
    void reply.status(error.status).send(errorBody(error.type, error.message, error.code, error.param));
    return;
  }

  if (hasZodFastifySchemaValidationErrors(error)) {
    const first = error.validation[0];
    const param = first ? toParam(first.instancePath) : null;
    const reason = first?.message ?? 'Invalid request';
    const message = param ? `${param}: ${reason}` : reason;
    void reply.status(400).send(errorBody('invalid_request_error', message, 'invalid_request', param));
    return;
  }

  // A handler returned something its own response schema rejects. That is our bug, not the caller's.
  if (!isResponseSerializationError(error)) {
    const status = error.statusCode;
    if (status !== undefined && status >= 400 && status < 500) {
      // Fastify's own 4xx errors (malformed JSON, body too large, unsupported media type).
      const type: ApiErrorType = status === 404 ? 'not_found_error' : 'invalid_request_error';
      void reply.status(status).send(errorBody(type, error.message));
      return;
    }
  }

  request.log.error({ err: error }, 'unhandled error');
  void reply.status(500).send(errorBody('api_error', 'Internal server error', 'internal_error'));
}

export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler(handleError);
}
