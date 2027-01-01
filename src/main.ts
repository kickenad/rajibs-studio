import { createServer } from './server.ts';
import { ConfigError, loadConfig, type Config } from './shared/config.ts';
import { createDatabase } from './shared/db/client.ts';
import { webDistDir } from './shared/paths.ts';

function readConfig(): Config {
  try {
    return loadConfig(process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}

const config = readConfig();
let shuttingDown = false;

const db = createDatabase(config, {
  onIdleError: (error) => {
    app.log.error({ err: error }, 'idle database connection failed');
  },
});

const app = await createServer({
  config,
  db,
  webRoot: webDistDir,
  isShuttingDown: () => shuttingDown,
});

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'shutting down');

  const forceExit = setTimeout(() => {
    app.log.error('shutdown timed out, exiting with requests still open');
    process.exit(1);
  }, config.shutdownTimeoutMs);
  forceExit.unref();

  try {
    // Stops accepting connections and waits for in-flight requests before the pool closes.
    await app.close();
    await db.close();
  } catch (error) {
    app.log.error({ err: error }, 'shutdown failed');
    process.exitCode = 1;
  }
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

try {
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  app.log.fatal({ err: error }, 'failed to start');
  await db.close();
  process.exit(1);
}
