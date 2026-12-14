// Repeatable performance check: p50/p95 latency of the heaviest read endpoints
// on a project with many tasks, with and without database indexes.
//
//   npm run perf -w server                 -> with indexes (normal mode)
//   npm run perf -w server -- --no-indexes -> baseline without task indexes
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dbFile = path.join(os.tmpdir(), `trello-perf-${process.pid}.db`);
process.env.NODE_ENV = 'test';
process.env.DB_PATH = dbFile;

const TASKS = 50000;
const COMMENTS = 20000;
const PROJECTS = 20;
const REQUESTS = 100;
const noIndexes = process.argv.includes('--no-indexes');

const { db } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');

if (noIndexes) {
  db.exec(
    'DROP INDEX IF EXISTS idx_tasks_board; DROP INDEX IF EXISTS idx_tasks_assignee; DROP INDEX IF EXISTS idx_comments_task;',
  );
}

// ---- data: one user, 20 projects, 50 000 tasks and 20 000 comments ----
const server = http.createServer(createApp()).listen(0);
const base = `http://localhost:${server.address().port}/api`;
const reg = await fetch(`${base}/auth/register`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'perf@test.kz', name: 'Perf', password: 'password123' }),
});
const cookie = reg.headers.get('set-cookie').split(';')[0];
const user = (await reg.json()).user;
const headers = { cookie, 'Content-Type': 'application/json' };

const projectIds = [];
for (let i = 0; i < PROJECTS; i++) {
  const r = await fetch(`${base}/projects`, { method: 'POST', headers, body: JSON.stringify({ name: `P${i}` }) });
  projectIds.push((await r.json()).project.id);
}
db.exec('BEGIN');
const cols = db.prepare('SELECT id, project_id FROM board_columns').all();
const ins = db.prepare(
  'INSERT INTO tasks (project_id, column_id, title, assignee_id, priority, position) VALUES (?, ?, ?, ?, ?, ?)',
);
for (let i = 0; i < TASKS; i++) {
  const c = cols[i % cols.length];
  ins.run(c.project_id, c.id, `Task ${i}`, i % 3 === 0 ? user.id : null, ['low', 'medium', 'high'][i % 3], i);
}
const insC = db.prepare('INSERT INTO comments (task_id, user_id, body) VALUES (?, ?, ?)');
for (let i = 0; i < COMMENTS; i++) insC.run(1 + ((i * 7) % TASKS), user.id, `Comment ${i}`);
db.exec('COMMIT');

// ---- measurement ----
async function measure(label, url) {
  for (let i = 0; i < 10; i++) await fetch(url, { headers }); // warm-up
  const times = [];
  for (let i = 0; i < REQUESTS; i++) {
    const t0 = performance.now();
    const r = await fetch(url, { headers });
    await r.arrayBuffer();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const p = (q) => times[Math.floor(q * (times.length - 1))].toFixed(2);
  console.log(`${label.padEnd(32)} p50 ${p(0.5).padStart(7)} ms   p95 ${p(0.95).padStart(7)} ms`);
}

console.log(
  `\nMode: ${noIndexes ? 'WITHOUT task indexes (baseline)' : 'WITH indexes'} | ${TASKS} tasks, ${COMMENTS} comments, ${PROJECTS} projects, ${REQUESTS} requests each\n`,
);
await measure('GET /projects/:id (board)', `${base}/projects/${projectIds[0]}`);
await measure('GET /me/tasks (page 1)', `${base}/me/tasks?limit=20`);
await measure('GET /projects/:id/stats', `${base}/projects/${projectIds[0]}/stats`);

server.close();
for (const f of [dbFile, `${dbFile}-wal`, `${dbFile}-shm`]) fs.rmSync(f, { force: true });
