import { db } from './db.js';

export const TASK_SELECT = `
  SELECT t.id, t.project_id AS projectId, t.column_id AS columnId, t.title, t.description,
         t.assignee_id AS assigneeId, u.name AS assigneeName, t.due_date AS dueDate,
         t.priority, t.position, t.version, t.completed_at AS completedAt,
         t.created_at AS createdAt, t.updated_at AS updatedAt,
         (SELECT COUNT(*) FROM comments c WHERE c.task_id = t.id) AS commentCount
  FROM tasks t
  LEFT JOIN users u ON u.id = t.assignee_id`;

export function getTask(taskId) {
  return db.prepare(`${TASK_SELECT} WHERE t.id = ?`).get(taskId);
}

export function getMembers(projectId) {
  return db
    .prepare(
      `SELECT u.id, u.name, u.email, pm.role, pm.joined_at AS joinedAt
       FROM project_members pm JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id = ?
       ORDER BY CASE pm.role WHEN 'owner' THEN 0 WHEN 'member' THEN 1 ELSE 2 END, u.name`,
    )
    .all(projectId);
}

export function getBoard(projectId) {
  const columns = db
    .prepare('SELECT id, name, position FROM board_columns WHERE project_id = ? ORDER BY position, id')
    .all(projectId)
    .map((c) => ({ ...c, tasks: [] }));
  const byId = new Map(columns.map((c) => [c.id, c]));
  const tasks = db.prepare(`${TASK_SELECT} WHERE t.project_id = ? ORDER BY t.position, t.id`).all(projectId);
  for (const t of tasks) byId.get(t.columnId)?.tasks.push(t);
  return columns;
}

export function projectDto(p) {
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    ownerId: p.owner_id,
    archived: Boolean(p.archived),
    createdAt: p.created_at,
  };
}

/** The right-most column is treated as "Done". */
export function doneColumnId(projectId) {
  return db
    .prepare('SELECT id FROM board_columns WHERE project_id = ? ORDER BY position DESC, id DESC LIMIT 1')
    .get(projectId)?.id;
}
