// Resets the database and fills it with demo data.
// Usage: npm run seed   (all demo passwords: password123)
import bcrypt from 'bcryptjs';
import { db, tx, logActivity } from './db.js';

const PASSWORD = 'password123';
const hash = bcrypt.hashSync(PASSWORD, 10);

const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};

tx(() => {
  for (const t of [
    'activity',
    'comments',
    'tasks',
    'board_columns',
    'invitations',
    'project_members',
    'projects',
    'users',
  ]) {
    db.exec(`DELETE FROM ${t}`);
  }
  db.exec('DELETE FROM sqlite_sequence');

  const addUser = db.prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)');
  const [alice, bob, carol, dave] = [
    ['alice@demo.kz', 'Alice (owner)'],
    ['bob@demo.kz', 'Bob (member)'],
    ['carol@demo.kz', 'Carol (viewer)'],
    ['dave@demo.kz', 'Dave (invited)'],
  ].map(([email, name]) => Number(addUser.run(email, name, hash).lastInsertRowid));

  const pid = Number(
    db
      .prepare('INSERT INTO projects (name, description, owner_id) VALUES (?, ?, ?)')
      .run('Diploma Website', 'Demo project: university website redesign', alice).lastInsertRowid,
  );
  const addMember = db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)');
  addMember.run(pid, alice, 'owner');
  addMember.run(pid, bob, 'member');
  addMember.run(pid, carol, 'viewer');

  const addCol = db.prepare('INSERT INTO board_columns (project_id, name, position) VALUES (?, ?, ?)');
  const [todo, doing, done] = ['To Do', 'In Progress', 'Done'].map((n, i) =>
    Number(addCol.run(pid, n, i).lastInsertRowid),
  );

  const addTask = db.prepare(
    `INSERT INTO tasks (project_id, column_id, title, description, assignee_id, due_date, priority, position, created_by, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const tasks = [
    [todo, 'Design login page', 'Wireframe + final mockup', bob, day(3), 'high'],
    [todo, 'Write API documentation', 'OpenAPI for all endpoints', alice, day(7), 'medium'],
    [todo, 'Prepare demo data', '', null, null, 'low'],
    [doing, 'Implement drag & drop', 'Native HTML5 DnD + optimistic UI', bob, day(-1), 'high'],
    [doing, 'Set up CI', 'GitHub Actions: install, test, build', alice, day(1), 'medium'],
    [done, 'Choose tech stack', 'Vue 3 + Express + SQLite', alice, day(-5), 'medium'],
  ];
  const positions = {};
  for (const [col, title, desc, assignee, due, prio] of tasks) {
    positions[col] = (positions[col] ?? -1) + 1;
    const tid = Number(
      addTask.run(
        pid,
        col,
        title,
        desc,
        assignee,
        due,
        prio,
        positions[col],
        alice,
        col === done ? new Date().toISOString().replace('T', ' ').slice(0, 19) : null,
      ).lastInsertRowid,
    );
    logActivity({ projectId: pid, taskId: tid, userId: alice, action: 'task.created', details: title });
  }
  db.prepare('INSERT INTO comments (task_id, user_id, body) VALUES (?, ?, ?)').run(
    4,
    alice,
    'Do not forget the rollback on error!',
  );
  db.prepare('INSERT INTO comments (task_id, user_id, body) VALUES (?, ?, ?)').run(
    4,
    bob,
    'Done, will show on the demo.',
  );

  // Dave has a pending invitation to accept in the UI.
  db.prepare("INSERT INTO invitations (project_id, invitee_id, inviter_id, role) VALUES (?, ?, ?, 'member')").run(
    pid,
    dave,
    alice,
  );

  // A second project owned by Bob so Alice is not a member of everything.
  const pid2 = Number(
    db
      .prepare('INSERT INTO projects (name, description, owner_id) VALUES (?, ?, ?)')
      .run("Bob's personal", 'Private project of Bob', bob).lastInsertRowid,
  );
  addMember.run(pid2, bob, 'owner');
  ['To Do', 'In Progress', 'Done'].forEach((n, i) => addCol.run(pid2, n, i));
});

console.log('Database seeded. Demo accounts (password: %s):', PASSWORD);
console.log('  alice@demo.kz  - owner of "Diploma Website"');
console.log('  bob@demo.kz    - member');
console.log('  carol@demo.kz  - viewer');
console.log('  dave@demo.kz   - has a pending invitation');
