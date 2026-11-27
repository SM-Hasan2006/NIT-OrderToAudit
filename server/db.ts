import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import path from 'path';

let singletonDb: DatabaseSync | null = null;

export function createDatabase(dbPath?: string): DatabaseSync {
  const targetPath = dbPath ?? process.env.DB_PATH ?? path.resolve(process.cwd(), 'data', 'nexora.db');
  if (targetPath !== ':memory:') {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }
  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');

  const migrationPath = path.resolve(process.cwd(), 'database', 'migrations', '001_init.sql');
  const sql = fs.readFileSync(migrationPath, 'utf-8');
  db.exec(sql);
  return db;
}

export function getDb(): DatabaseSync {
  if (!singletonDb) {
    singletonDb = createDatabase();
  }
  return singletonDb;
}

export function runInTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback failure if already rolled back
    }
    throw err;
  }
}
