// Unit tests for requireProjectRole: direct calls against in-memory SQLite.
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:';

const { db } = await import('../src/db.js');
const { requireProjectRole } = await import('../src/access.js');

const ids = {};

before(() => {
  const addUser = db.prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)');
  for (const name of ['owner', 'member', 'viewer', 'stranger']) {
    ids[name] = Number(addUser.run(`${name}@unit.kz`, name, 'x').lastInsertRowid);
  }
  const addProject = db.prepare('INSERT INTO projects (name, owner_id, archived) VALUES (?, ?, ?)');
  const addMember = db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)');
  for (const [key, archived] of [
    ['active', 0],
    ['archived', 1],
  ]) {
    ids[key] = Number(addProject.run(`${key} project`, ids.owner, archived).lastInsertRowid);
    addMember.run(ids[key], ids.owner, 'owner');
    addMember.run(ids[key], ids.member, 'member');
    addMember.run(ids[key], ids.viewer, 'viewer');
  }
});

/** Asserts that fn throws an HttpError with the given status and code. */
const assertHttpError = (fn, status, code) => assert.throws(fn, (err) => err.status === status && err.code === code);

describe('requireProjectRole', () => {
  test('owner passes every role check and gets project + role', () => {
    for (const min of ['viewer', 'member', 'owner']) {
      const { project, role } = requireProjectRole(ids.active, ids.owner, min);
      assert.equal(project.id, ids.active);
      assert.equal(role, 'owner');
    }
  });

  test('member can act as member but not as owner (403)', () => {
    assert.equal(requireProjectRole(ids.active, ids.member, 'member').role, 'member');
    assertHttpError(() => requireProjectRole(ids.active, ids.member, 'owner'), 403, 'FORBIDDEN');
  });

  test('viewer can only read (member action -> 403)', () => {
    assert.equal(requireProjectRole(ids.active, ids.viewer, 'viewer').role, 'viewer');
    assertHttpError(() => requireProjectRole(ids.active, ids.viewer, 'member'), 403, 'FORBIDDEN');
  });

  test('non-member gets 404 so the project existence is not revealed', () => {
    assertHttpError(() => requireProjectRole(ids.active, ids.stranger, 'viewer'), 404, 'NOT_FOUND');
  });

  test('missing project gets 404', () => {
    assertHttpError(() => requireProjectRole(999999, ids.owner, 'viewer'), 404, 'NOT_FOUND');
  });

  test('archived project: writes are rejected with 409 PROJECT_ARCHIVED', () => {
    assertHttpError(() => requireProjectRole(ids.archived, ids.member, 'member'), 409, 'PROJECT_ARCHIVED');
    assertHttpError(() => requireProjectRole(ids.archived, ids.owner, 'owner'), 409, 'PROJECT_ARCHIVED');
  });

  test('archived project: reading and allowArchived still work', () => {
    assert.equal(requireProjectRole(ids.archived, ids.viewer, 'viewer').role, 'viewer');
    assert.equal(requireProjectRole(ids.archived, ids.owner, 'owner', { allowArchived: true }).role, 'owner');
  });
});
