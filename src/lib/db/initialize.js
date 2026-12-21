import fs from 'node:fs';
import path from 'node:path';
import { SQLITE_MIGRATIONS } from '@/lib/db/migrations';

/**
 * Ensures the parent directory for the SQLite file exists and executes
 * any pending versioned migrations inside atomic transactions.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} resolvedDbPath
 */
export function applyPendingMigrations(db, resolvedDbPath) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all();
  const applied = new Set(appliedRows.map((row) => row.version));

  const insertMigration = db.prepare(
    'INSERT INTO schema_migrations (version, name) VALUES (?, ?)'
  );

  for (const migration of SQLITE_MIGRATIONS) {
    if (applied.has(migration.version)) {
      continue;
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration.sql);
      insertMigration.run(migration.version, migration.name);
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure when transaction already aborted
      }
      throw new Error(
        `Failed to apply SQLite migration ${migration.version}_${migration.name} at ${resolvedDbPath}: ${error.message}`
      );
    }
  }
}

export function ensureDatabaseDirectory(resolvedDbPath) {
  if (resolvedDbPath === ':memory:') return;
  const dir = path.dirname(resolvedDbPath);
  fs.mkdirSync(dir, { recursive: true });
}
