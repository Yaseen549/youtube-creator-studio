import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getServerEnv } from '@/lib/env';
import {
  applyPendingMigrations,
  ensureDatabaseDirectory,
} from '@/lib/db/initialize';

const connections = new Map();

export function resolveDatabasePath(rawPath) {
  const configured = (rawPath ?? getServerEnv().DATABASE_PATH).trim();
  if (!configured) {
    throw new Error('DATABASE_PATH is not configured.');
  }
  if (configured === ':memory:') {
    return ':memory:';
  }
  return path.isAbsolute(configured)
    ? configured
    : path.resolve(process.cwd(), configured);
}

/**
 * Returns an initialized, server-only SQLite DatabaseSync connection.
 * Automatically creates directories and runs ordered migrations on first access.
 */
export function getDatabase(pathOverride) {
  if (typeof window !== 'undefined') {
    throw new Error('getDatabase must only be called on the server.');
  }

  const resolvedPath = resolveDatabasePath(pathOverride);
  const existing = connections.get(resolvedPath);
  if (existing) {
    return existing;
  }

  ensureDatabaseDirectory(resolvedPath);
  const db = new DatabaseSync(resolvedPath);
  applyPendingMigrations(db, resolvedPath);

  if (resolvedPath !== ':memory:') {
    connections.set(resolvedPath, db);
  }
  return db;
}

/**
 * Executes a callback inside an atomic SQLite transaction (BEGIN IMMEDIATE ... COMMIT).
 * @template T
 * @param {(db: import('node:sqlite').DatabaseSync) => T} fn
 * @param {string} [pathOverride]
 * @returns {T}
 */
export function withTransaction(fn, pathOverride) {
  const db = getDatabase(pathOverride);
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn(db);
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback error if transaction already closed
    }
    throw error;
  }
}

/**
 * Returns applied migration records from `schema_migrations` for diagnostics/tests.
 */
export function listAppliedMigrations(pathOverride) {
  const db = getDatabase(pathOverride);
  return db
    .prepare('SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC')
    .all();
}

export function closeDatabase(pathOverride) {
  if (!pathOverride) {
    for (const [key, db] of connections.entries()) {
      db.close();
      connections.delete(key);
    }
    return;
  }
  const resolvedPath = resolveDatabasePath(pathOverride);
  const db = connections.get(resolvedPath);
  if (db) {
    db.close();
    connections.delete(resolvedPath);
  }
}
