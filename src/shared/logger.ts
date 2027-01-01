import type { FastifyServerOptions } from 'fastify';

import type { Config } from './config.ts';

type LoggerOptions = Exclude<FastifyServerOptions['logger'], boolean | undefined>;

// Cloud Logging reads `severity` and `message`; pino's defaults are `level` and `msg`.
const SEVERITY: Record<string, string> = {
  trace: 'DEBUG',
  debug: 'DEBUG',
  info: 'INFO',
  warn: 'WARNING',
  error: 'ERROR',
  fatal: 'CRITICAL',
};

const SENSITIVE_HEADERS = ['authorization', 'cookie', 'set-cookie', 'x-api-key', 'proxy-authorization'];

export const REDACTED = '[REDACTED]';

export function loggerOptions(config: Pick<Config, 'logLevel'>): LoggerOptions {
  return {
    level: config.logLevel,
    messageKey: 'message',
    formatters: {
      level: (label) => ({ severity: SEVERITY[label] ?? 'DEFAULT', level: label }),
    },
    redact: {
      censor: REDACTED,
      paths: SENSITIVE_HEADERS.flatMap((header) => [
        `headers["${header}"]`,
        `req.headers["${header}"]`,
        `res.headers["${header}"]`,
        `request.headers["${header}"]`,
        `response.headers["${header}"]`,
      ]),
    },
  };
}
