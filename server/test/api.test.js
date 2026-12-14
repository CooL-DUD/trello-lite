// Integration tests: real Express app + in-memory SQLite.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:';

const { default: request } = await import('supertest');
const { createApp } = await import('../src/app.js');
const app = createApp();

/** Registers a user and returns a supertest agent that keeps the auth cookie. */
async function userAgent(name) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register').send({ email: `${name}@test.kz`, name, password: 'password123' });
  assert.equal(res.status, 201);
  agent.user = res.body.user;
  return agent;
}

let owner, member, viewer, stranger, project, board;

before(async () => {
  owner = await userAgent('owner');
  member = await userAgent('member');
  viewer = await userAgent('viewer');
  stranger = await userAgent('stranger');

  const created = await owner.post('/api/projects').send({ name: 'Test project' });
  project = created.body.project;

  for (const [agent, role] of [
    [member, 'member'],
    [viewer, 'viewer'],
  ]) {
    const inv = await owner.post(`/api/projects/${project.id}/invitations`).send({ email: agent.user.email, role });
    assert.equal(inv.status, 201);
    const acc = await agent.post(`/api/invitations/${inv.body.invitation.id}/accept`);
    assert.equal(acc.status, 200);
  }
  board = (await owner.get(`/api/projects/${project.id}`)).body;
});

test('health endpoint responds', async () => {
  const res = await request(app).get('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'ok');
});

test('register rejects invalid data with 400 and details', async () => {
  const res = await request(app).post('/api/auth/register').send({ email: 'not-an-email', name: '', password: '123' });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  assert.ok(res.body.error.details.length >= 2);
});

test('register rejects duplicate email with 409', async () => {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ email: 'owner@test.kz', name: 'X', password: 'password123' });
  assert.equal(res.status, 409);
});

test('login with wrong password returns 401, correct one sets cookie', async () => {
  const bad = await request(app).post('/api/auth/login').send({ email: 'owner@test.kz', password: 'wrong-password' });
  assert.equal(bad.status, 401);
  const ok = await request(app).post('/api/auth/login').send({ email: 'owner@test.kz', password: 'password123' });
  assert.equal(ok.status, 200);
  assert.match(ok.headers['set-cookie'][0], /token=.*HttpOnly/i);
});

test('protected endpoints require authentication', async () => {
  const res = await request(app).get('/api/projects');
  assert.equal(res.status, 401);
});

test('new project gets 3 default columns and creator is owner', async () => {
  assert.equal(project.role, 'owner');
  assert.deepEqual(
    board.columns.map((c) => c.name),
    ['To Do', 'In Progress', 'Done'],
  );
  assert.equal(board.members.length, 3);
});

test('non-member cannot read a project (404, no IDOR)', async () => {
  const res = await stranger.get(`/api/projects/${project.id}`);
  assert.equal(res.status, 404);
});

test('cannot invite unregistered email or an existing member', async () => {
  const unknown = await owner.post(`/api/projects/${project.id}/invitations`).send({ email: 'nobody@test.kz' });
  assert.equal(unknown.status, 404);
  const again = await owner.post(`/api/projects/${project.id}/invitations`).send({ email: member.user.email });
  assert.equal(again.status, 409);
});

test('only the owner can invite people', async () => {
  const res = await member.post(`/api/projects/${project.id}/invitations`).send({ email: stranger.user.email });
  assert.equal(res.status, 403);
});

test('viewer cannot create tasks, member can', async () => {
  const columnId = board.columns[0].id;
  const denied = await viewer.post(`/api/projects/${project.id}/tasks`).send({ columnId, title: 'Nope' });
  assert.equal(denied.status, 403);
  const ok = await member
    .post(`/api/projects/${project.id}/tasks`)
    .send({ columnId, title: 'Write tests', priority: 'high' });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.task.version, 1);
});

test('updating a task with a stale version returns 409 conflict', async () => {
  const { body } = await member
    .post(`/api/projects/${project.id}/tasks`)
    .send({ columnId: board.columns[0].id, title: 'Shared task' });
  const task = body.task;
  const first = await owner.patch(`/api/tasks/${task.id}`).send({ version: task.version, title: 'Edited by owner' });
  assert.equal(first.status, 200);
  assert.equal(first.body.task.version, 2);
  const second = await member.patch(`/api/tasks/${task.id}`).send({ version: task.version, title: 'Edited by member' });
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, 'VERSION_CONFLICT');
  assert.equal(second.body.error.current.title, 'Edited by owner');
});

test('moving a task to Done updates column, order and stats', async () => {
  const [todo, , done] = board.columns;
  const { body } = await member
    .post(`/api/projects/${project.id}/tasks`)
    .send({ columnId: todo.id, title: 'Finish me' });
  const moved = await member.post(`/api/tasks/${body.task.id}/move`).send({ version: 1, columnId: done.id, index: 0 });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.task.columnId, done.id);
  assert.equal(moved.body.task.position, 0);
  assert.ok(moved.body.task.completedAt);

  const stats = await viewer.get(`/api/projects/${project.id}/stats`);
  assert.equal(stats.status, 200);
  assert.equal(stats.body.totals.done, 1);
  assert.equal(stats.body.totals.completedThisWeek, 1);
});

test('users can delete only their own comments', async () => {
  const { body } = await member
    .post(`/api/projects/${project.id}/tasks`)
    .send({ columnId: board.columns[0].id, title: 'Discuss' });
  const c = await member.post(`/api/tasks/${body.task.id}/comments`).send({ body: '<script>alert(1)</script>' });
  assert.equal(c.status, 201);
  const denied = await owner.delete(`/api/comments/${c.body.comment.id}`);
  assert.equal(denied.status, 403);
  const ok = await member.delete(`/api/comments/${c.body.comment.id}`);
  assert.equal(ok.status, 204);
});

test('requests from a foreign Origin are rejected (CSRF defence)', async () => {
  const res = await owner.post('/api/projects').set('Origin', 'https://evil.example').send({ name: 'Hacked' });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'BAD_ORIGIN');
});
