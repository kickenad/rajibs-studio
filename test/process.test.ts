import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer as createTcpServer } from 'node:net';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { repoRoot } from '../src/shared/paths.ts';
import { TEST_DATABASE_URL } from './helpers.ts';

async function freePort(): Promise<number> {
  const server = createTcpServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  server.close();
  await once(server, 'close');
  if (address === null || typeof address === 'string') throw new Error('no port assigned');
  return address.port;
}

interface Running {
  readonly child: ChildProcess;
  readonly output: () => string;
  readonly exit: Promise<number | null>;
}

function start(entry: string, env: Record<string, string>): Running {
  const child = spawn(process.execPath, [path.join(repoRoot, entry)], {
    cwd: repoRoot,
    // Only what the process needs: nothing from the test runner's own environment leaks in.
    env: { PATH: process.env.PATH ?? '', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
  const exit = once(child, 'exit').then(([code]) => code as number | null);
  return { child, output: () => output, exit };
}

async function waitForHealth(port: number, running: Running): Promise<Response> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    try {
      return await fetch(`http://127.0.0.1:${String(port)}/v1/health`);
    } catch (error) {
      if (running.child.exitCode !== null || Date.now() > deadline) {
        throw new Error(`server did not come up:\n${running.output()}`, { cause: error });
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

describe('the server process', () => {
  let running: Running | undefined;

  afterEach(() => {
    running?.child.kill('SIGKILL');
    running = undefined;
  });

  it('starts, answers GET /v1/health, and exits cleanly on SIGTERM', async () => {
    const port = await freePort();
    running = start('src/main.ts', {
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(port),
      DATABASE_URL: TEST_DATABASE_URL,
      GIT_COMMIT: 'abc1234',
    });

    const response = await waitForHealth(port, running);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'ok', commit: 'abc1234' });

    running.child.kill('SIGTERM');
    expect(await running.exit).toBe(0);
    expect(running.output()).toContain('shutting down');
    await expect(fetch(`http://127.0.0.1:${String(port)}/v1/health`)).rejects.toThrow();
  });

  it('refuses to start without a database URL and says why', async () => {
    running = start('src/main.ts', { NODE_ENV: 'production' });
    expect(await running.exit).toBe(1);
    expect(running.output()).toContain('DATABASE_URL is required');
  });

  it('exits non-zero when the port is already taken', async () => {
    const port = await freePort();
    const blocker = createTcpServer();
    blocker.listen(port, '127.0.0.1');
    await once(blocker, 'listening');
    try {
      running = start('src/main.ts', {
        HOST: '127.0.0.1',
        PORT: String(port),
        DATABASE_URL: TEST_DATABASE_URL,
      });
      expect(await running.exit).toBe(1);
      expect(running.output()).toContain('EADDRINUSE');
    } finally {
      blocker.close();
    }
  });
});

describe('the migration command', () => {
  it('exits non-zero when the database is unreachable', async () => {
    const running = start('src/migrate.ts', {
      DATABASE_URL: 'postgres://studio:studio@127.0.0.1:1/studio_test',
    });
    expect(await running.exit).toBe(1);
    expect(running.output()).toContain('ECONNREFUSED');
  });
});
