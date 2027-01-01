// Applies pending SQL migrations, then exits. Run as its own step before a new
// version takes traffic; the server does not migrate on boot.
import { ConfigError, loadConfig } from './shared/config.ts';
import { runMigrations } from './shared/db/migrations.ts';
import { migrationsDir } from './shared/paths.ts';

try {
  const config = loadConfig(process.env);
  const result = await runMigrations({
    databaseUrl: config.databaseUrl,
    migrationsFolder: migrationsDir,
  });
  console.log(
    `Applied ${String(result.applied)} migration(s). The database is at ${String(result.total)} in total.`,
  );
} catch (error) {
  console.error(error instanceof ConfigError ? error.message : error);
  process.exitCode = 1;
}
