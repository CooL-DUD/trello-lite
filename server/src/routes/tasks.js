import { Router } from 'express';
import { z } from 'zod';
import { db, tx, logActivity } from '../db.js';
import { HttpError, notFound, forbidden } from '../errors.js';
import { getRole, requireProjectRole, taskProjectId } from '../access.js';
import { doneColumnId, getTask, TASK_SELECT } from '../queries.js';
import { emitToProject } from '../realtime.js';

const router = Router();

const id = z.coerce.number().int().positive();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const priority = z.enum(['low', 'medium', 'high']);

const createSchema = z.object({
  columnId: id,
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5000).optional().default(''),
  assigneeId: id.nullable().optional(),
  dueDate: date.nullable().optional(),
  priority: priority.optional().default('medium'),
});
const updateSchema = z.object({
  version: z.number().int().positive(),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(5000).optional(),
  assigneeId: id.nullable().optional(),
  dueDate: date.nullable().optional(),
  priority: priority.optional(),
});
const moveSchema = z.object({
  version: z.number().int().positive(),
  columnId: id,
  index: z.number().int().min(0),
});
const commentSchema = z.object({ body: z.string().trim().min(1).max(2000) });
const myTasksSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional().default(''),
});

const conflict = (taskId) =>
  new HttpError(409, 'VERSION_CONFLICT', 'The task was changed by someone else. Reload and try again.', {
    current: getTask(taskId),
  });

function assertAssignee(projectId, assigneeId) {
  if (assigneeId && !getRole(projectId, assigneeId)) {
    throw new HttpError(400, 'INVALID_ASSIGNEE', 'Assignee must be a member of the project');
  }
}

function assertColumn(projectId, columnId) {
  const col = db.prepare('SELECT id, name FROM board_columns WHERE id = ? AND project_id = ?').get(columnId, projectId);
  if (!col) throw new HttpError(400, 'INVALID_COLUMN', 'Column does not belong to this project');
  return col;
}

// ---------- Tasks ----------

router.post('/projects/:projectId/tasks', (req, res) => {
  const projectId = id.parse(req.params.projectId);
  const data = createSchema.parse(req.body);
  requireProjectRole(projectId, req.user.id, 'member');
  assertColumn(projectId, data.columnId);
  assertAssignee(projectId, data.assigneeId);
  const taskId = tx(() => {
    const pos = db
      .prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM tasks WHERE column_id = ?')
      .get(data.columnId).p;
    const done = doneColumnId(projectId) === data.columnId;
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO tasks (project_id, column_id, title, description, assignee_id, due_date, priority, position, created_by, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ${done ? "datetime('now')" : 'NULL'})`,
      )
      .run(
        projectId,
        data.columnId,
        data.title,
        data.description,
        data.assigneeId ?? null,
        data.dueDate ?? null,
        data.priority,
        pos,
        req.user.id,
      );
    const tid = Number(lastInsertRowid);
    logActivity({ projectId, taskId: tid, userId: req.user.id, action: 'task.created', details: data.title });
    return tid;
  });
  emitToProject(projectId, { type: 'task.created', taskId, by: req.user.id });
  res.status(201).json({ task: getTask(taskId) });
});

router.get('/tasks/:taskId', (req, res) => {
  const taskId = id.parse(req.params.taskId);
  const projectId = taskProjectId(taskId);
  requireProjectRole(projectId, req.user.id, 'viewer');
  const comments = db
    .prepare(
      `SELECT c.id, c.body, c.created_at AS createdAt, u.id AS userId, u.name AS userName
       FROM comments c JOIN users u ON u.id = c.user_id WHERE c.task_id = ? ORDER BY c.created_at, c.id`,
    )
    .all(taskId);
  const activity = db
    .prepare(
      `SELECT a.id, a.action, a.details, a.created_at AS createdAt, u.name AS userName
       FROM activity a LEFT JOIN users u ON u.id = a.user_id WHERE a.task_id = ? ORDER BY a.created_at DESC, a.id DESC LIMIT 50`,
    )
    .all(taskId);
  res.json({ task: getTask(taskId), comments, activity });
});

router.patch('/tasks/:taskId', (req, res) => {
  const taskId = id.parse(req.params.taskId);
  const data = updateSchema.parse(req.body);
  const projectId = taskProjectId(taskId);
  requireProjectRole(projectId, req.user.id, 'member');
  assertAssignee(projectId, data.assigneeId);

  const map = {
    title: 'title',
    description: 'description',
    assigneeId: 'assignee_id',
    dueDate: 'due_date',
    priority: 'priority',
  };
  const changed = Object.keys(map).filter((k) => data[k] !== undefined);
  const sets = changed.map((k) => `${map[k]} = ?`);
  const values = changed.map((k) => data[k]);

  // Optimistic locking: the UPDATE only matches if nobody changed the task since the client loaded it.
  const { changes } = db
    .prepare(
      `UPDATE tasks SET ${[...sets, 'version = version + 1', "updated_at = datetime('now')"].join(', ')}
       WHERE id = ? AND version = ?`,
    )
    .run(...values, taskId, data.version);
  if (!changes) throw conflict(taskId);

  if (changed.length)
    logActivity({ projectId, taskId, userId: req.user.id, action: 'task.updated', details: changed.join(', ') });
  emitToProject(projectId, { type: 'task.updated', taskId, by: req.user.id });
  res.json({ task: getTask(taskId) });
});

router.post('/tasks/:taskId/move', (req, res) => {
  const taskId = id.parse(req.params.taskId);
  const data = moveSchema.parse(req.body);
  const projectId = taskProjectId(taskId);
  requireProjectRole(projectId, req.user.id, 'member');
  const target = assertColumn(projectId, data.columnId);
  const isDone = doneColumnId(projectId) === data.columnId;

  tx(() => {
    const before = db.prepare('SELECT column_id FROM tasks WHERE id = ?').get(taskId);
    const { changes } = db
      .prepare(
        `UPDATE tasks SET column_id = ?, version = version + 1, updated_at = datetime('now'),
                completed_at = ${isDone ? "COALESCE(completed_at, datetime('now'))" : 'NULL'}
         WHERE id = ? AND version = ?`,
      )
      .run(data.columnId, taskId, data.version);
    if (!changes) throw conflict(taskId);

    // Re-number positions in the target column with the task inserted at `index`.
    const ids = db
      .prepare('SELECT id FROM tasks WHERE column_id = ? AND id <> ? ORDER BY position, id')
      .all(data.columnId, taskId)
      .map((r) => r.id);
    ids.splice(Math.min(data.index, ids.length), 0, taskId);
    const setPos = db.prepare('UPDATE tasks SET position = ? WHERE id = ?');
    ids.forEach((tid, i) => setPos.run(i, tid));

    if (before.column_id !== data.columnId) {
      const from = db.prepare('SELECT name FROM board_columns WHERE id = ?').get(before.column_id)?.name;
      logActivity({
        projectId,
        taskId,
        userId: req.user.id,
        action: 'task.moved',
        details: `${from} → ${target.name}`,
      });
    }
  });
  emitToProject(projectId, { type: 'task.moved', taskId, by: req.user.id });
  res.json({ task: getTask(taskId) });
});

router.delete('/tasks/:taskId', (req, res) => {
  const taskId = id.parse(req.params.taskId);
  const projectId = taskProjectId(taskId);
  requireProjectRole(projectId, req.user.id, 'member');
  const title = db.prepare('SELECT title FROM tasks WHERE id = ?').get(taskId).title;
  db.prepare('DELETE FROM tasks WHERE id = ?').run(taskId);
  logActivity({ projectId, userId: req.user.id, action: 'task.deleted', details: title });
  emitToProject(projectId, { type: 'task.deleted', taskId, by: req.user.id });
  res.status(204).end();
});

// ---------- Comments ----------

router.post('/tasks/:taskId/comments', (req, res) => {
  const taskId = id.parse(req.params.taskId);
  const { body } = commentSchema.parse(req.body);
  const projectId = taskProjectId(taskId);
  requireProjectRole(projectId, req.user.id, 'member');
  const { lastInsertRowid } = db
    .prepare('INSERT INTO comments (task_id, user_id, body) VALUES (?, ?, ?)')
    .run(taskId, req.user.id, body);
  logActivity({ projectId, taskId, userId: req.user.id, action: 'comment.added' });
  emitToProject(projectId, { type: 'comment.added', taskId, by: req.user.id });
  res.status(201).json({
    comment: {
      id: Number(lastInsertRowid),
      body,
      userId: req.user.id,
      userName: req.user.name,
      createdAt: new Date().toISOString(),
    },
  });
});

router.delete('/comments/:commentId', (req, res) => {
  const commentId = id.parse(req.params.commentId);
  const comment = db.prepare('SELECT * FROM comments WHERE id = ?').get(commentId);
  if (!comment) throw notFound('Comment');
  const projectId = taskProjectId(comment.task_id);
  requireProjectRole(projectId, req.user.id, 'viewer');
  if (comment.user_id !== req.user.id) throw forbidden('You can delete only your own comments');
  db.prepare('DELETE FROM comments WHERE id = ?').run(commentId);
  emitToProject(projectId, { type: 'comment.deleted', taskId: comment.task_id, by: req.user.id });
  res.status(204).end();
});

// ---------- My tasks (across all projects, paginated + search) ----------

router.get('/me/tasks', (req, res) => {
  const { page, limit, q } = myTasksSchema.parse(req.query);
  const where = `t.assignee_id = ? AND EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = t.project_id AND pm.user_id = ?)
                 AND (? = '' OR t.title LIKE ? OR t.description LIKE ?)`;
  const like = `%${q}%`;
  const params = [req.user.id, req.user.id, q, like, like];
  const total = db.prepare(`SELECT COUNT(*) AS n FROM tasks t WHERE ${where}`).get(...params).n;
  const items = db
    .prepare(
      `SELECT x.*, p.name AS projectName, c.name AS columnName FROM (${TASK_SELECT} WHERE ${where}) x
       JOIN projects p ON p.id = x.projectId JOIN board_columns c ON c.id = x.columnId
       ORDER BY x.dueDate IS NULL, x.dueDate, x.id LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, (page - 1) * limit);
  res.json({ items, page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) });
});

export default router;
