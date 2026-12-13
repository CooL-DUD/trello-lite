import { db } from './db.js';
import { HttpError, notFound, forbidden } from './errors.js';

const RANK = { viewer: 1, member: 2, owner: 3 };

export function getRole(projectId, userId) {
  return (
    db.prepare('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, userId)
      ?.role || null
  );
}

/**
 * Central authorization check used by every project-scoped endpoint.
 * - Non-members get 404 (we do not reveal that the project exists).
 * - Archived projects are read-only unless allowArchived is set.
 */
export function requireProjectRole(projectId, userId, minRole, { allowArchived = false } = {}) {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  const role = project ? getRole(projectId, userId) : null;
  if (!project || !role) throw notFound('Project');
  if (RANK[role] < RANK[minRole]) throw forbidden(`This action requires the "${minRole}" role`);
  if (minRole !== 'viewer' && project.archived && !allowArchived) {
    throw new HttpError(409, 'PROJECT_ARCHIVED', 'Project is archived and read-only');
  }
  return { project, role };
}

export function taskProjectId(taskId) {
  const row = db.prepare('SELECT project_id FROM tasks WHERE id = ?').get(taskId);
  if (!row) throw notFound('Task');
  return row.project_id;
}

export function columnProjectId(columnId) {
  const row = db.prepare('SELECT project_id FROM board_columns WHERE id = ?').get(columnId);
  if (!row) throw notFound('Column');
  return row.project_id;
}
