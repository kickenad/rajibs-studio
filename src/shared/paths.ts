import path from 'node:path';

// This file sits at src/shared/ in development and dist/shared/ once compiled,
// so the repository root is two levels up in both.
export const repoRoot = path.resolve(import.meta.dirname, '..', '..');

export const migrationsDir = path.join(repoRoot, 'migrations');

export const webDistDir = path.join(repoRoot, 'web', 'dist');
