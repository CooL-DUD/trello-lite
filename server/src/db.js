import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

export const db = new DatabaseSync(config.dbPath);

db.exec('PRAGMA foreign_keys = ON;');
if (config.dbPath !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
db.exec(fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

/** Runs fn inside a transaction. Rolls back if fn throws. */
export function tx(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function logActivity({ projectId, taskId = null, userId, action, details = '' }) {
  db.prepare('INSERT INTO activity (project_id, task_id, user_id, action, details) VALUES (?, ?, ?, ?, ?)').run(
    projectId,
    taskId,
    userId,
    action,
    details,
  );
}
