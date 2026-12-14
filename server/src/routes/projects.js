import { Router } from 'express';
import { z } from 'zod';
import { db, tx, logActivity } from '../db.js';
import { HttpError, notFound } from '../errors.js';
import { requireProjectRole } from '../access.js';
import { doneColumnId, getBoard, getMembers, projectDto } from '../queries.js';
import { emitToProject, emitToUser } from '../realtime.js';

const router = Router();

const id = z.coerce.number().int().positive();
const createSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(1000).optional().default(''),
});
const updateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(1000).optional(),
  archived: z.boolean().optional(),
});
const roleSchema = z.object({ role: z.enum(['member', 'viewer']) });
const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(['member', 'viewer']).default('member'),
});
const columnSchema = z.object({ name: z.string().trim().min(1).max(60) });

const DEFAULT_COLUMNS = ['To Do', 'In Progress', 'Done'];

// ---------- Projects ----------

router.get('/', (req, res) => {
  const archived = req.query.archived === 'true' ? 1 : 0;
  const rows = db
    .prepare(
      `SELECT p.*, pm.role,
              (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS taskCount,
              (SELECT COUNT(*) FROM project_members m WHERE m.project_id = p.id) AS memberCount
       FROM projects p
       JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?
       WHERE p.archived = ?
       ORDER BY p.created_at DESC, p.id DESC`,
    )
    .all(req.user.id, archived);
  res.json({
    items: rows.map((r) => ({ ...projectDto(r), role: r.role, taskCount: r.taskCount, memberCount: r.memberCount })),
  });
});

router.post('/', (req, res) => {
  const data = createSchema.parse(req.body);
  const projectId = tx(() => {
    const { lastInsertRowid } = db
      .prepare('INSERT INTO projects (name, description, owner_id) VALUES (?, ?, ?)')
      .run(data.name, data.description, req.user.id);
    const pid = Number(lastInsertRowid);
    db.prepare("INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, 'owner')").run(pid, req.user.id);
    const insertCol = db.prepare('INSERT INTO board_columns (project_id, name, position) VALUES (?, ?, ?)');
    DEFAULT_COLUMNS.forEach((name, i) => insertCol.run(pid, name, i));
    logActivity({ projectId: pid, userId: req.user.id, action: 'project.created', details: data.name });
    return pid;
  });
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  res.status(201).json({ project: { ...projectDto(project), role: 'owner' } });
});

router.get('/:projectId', (req, res) => {
  const projectId = id.parse(req.params.projectId);
  const { project, role } = requireProjectRole(projectId, req.user.id, 'viewer');
  res.json({
    project: { ...projectDto(project), role },
    columns: getBoard(projectId),
    members: getMembers(projectId),
  });
});

router.patch('/:projectId', (req, res) => {
  const projectId = id.parse(req.params.projectId);
  const data = updateSchema.parse(req.body);
  requireProjectRole(projectId, req.user.id, 'owner', { allowArchived: true });
  const fields = [];
  const values = [];
  if (data.name !== undefined) fields.push('name = ?') && values.push(data.name);
  if (data.description !== undefined) fields.push('description = ?') && values.push(data.description);
  if (data.archived !== undefined) fields.push('archived = ?') && values.push(data.archived ? 1 : 0);
  if (fields.length) db.prepare(`UPDATE projects SET ${fields.join(', ')} WHERE id = ?`).run(...values, projectId);
  emitToProject(projectId, { type: 'project.updated', by: req.user.id });
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  res.json({ project: { ...projectDto(project), role: 'owner' } });
});

router.delete('/:projectId', (req, res) => {
  const projectId = id.parse(req.params.projectId);
  requireProjectRole(projectId, req.user.id, 'owner', { allowArchived: true });
  db.prepare('DELETE FROM projects WHERE id = ?').run(projectId);
  emitToProject(projectId, { type: 'project.deleted', by: req.user.id });
  res.status(204).end();
});

// ---------- Members ----------

router.get('/:projectId/members', (req, res) => {
  const projectId = id.parse(req.params.projectId);
  requireProjectRole(projectId, req.user.id, 'viewer');
  res.json({ items: getMembers(projectId) });
});

router.patch('/:projectId/members/:userId', (req, res) => {
  const projectId = id.parse(req.params.projectId);
  const userId = id.parse(req.params.userId);
  const { role } = roleSchema.parse(req.body);
  const { project } = requireProjectRole(projectId, req.user.id, 'owner', { allowArchived: true });
  if (userId === project.owner_id) throw new HttpError(400, 'OWNER_ROLE', 'The owner role cannot be changed');
  const { changes } = db
    .prepare('UPDATE project_members SET role = ? WHERE project_id = ? AND user_id = ?')
    .run(role, projectId, userId);
  if (!changes) throw notFound('Member');
  logActivity({ projectId, userId: req.user.id, action: 'member.role', details: `user ${userId} -> ${role}` });
  emitToProject(projectId, { type: 'members.changed', by: req.user.id });
  res.json({ items: getMembers(projectId) });
});

/** Owner removes a member, or a member/viewer leaves the project. */
router.delete('/:projectId/members/:userId', (req, res) => {
  const projectId = id.parse(req.params.projectId);
  const userId = id.parse(req.params.userId);
  const self = userId === req.user.id;
  const { project } = requireProjectRole(projectId, req.user.id, self ? 'viewer' : 'owner', { allowArchived: true });
  if (userId === project.owner_id) throw new HttpError(400, 'OWNER_LEAVE', 'The owner cannot leave the project');
  tx(() => {
    const { changes } = db
      .prepare('DELETE FROM project_members WHERE project_id = ? AND user_id = ?')
      .run(projectId, userId);
    if (!changes) throw notFound('Member');
    db.prepare('UPDATE tasks SET assignee_id = NULL WHERE project_id = ? AND assignee_id = ?').run(projectId, userId);
    logActivity({
      projectId,
      userId: req.user.id,
      action: self ? 'member.left' : 'member.removed',
      details: `user ${userId}`,
    });
  });
  emitToProject(projectId, { type: 'members.changed', by: req.user.id, removedUserId: userId });
  res.status(204).end();
});

// ---------- Invitations (owner side) ----------

router.get('/:projectId/invitations', (req, res) => {
  const projectId = id.parse(req.params.projectId);
  requireProjectRole(projectId, req.user.id, 'owner', { allowArchived: true });
  const items = db
    .prepare(
      `SELECT i.id, i.role, i.status, i.created_at AS createdAt, u.id AS inviteeId, u.name AS inviteeName, u.email AS inviteeEmail
       FROM invitations i JOIN users u ON u.id = i.invitee_id
       WHERE i.project_id = ? AND i.status = 'pending' ORDER BY i.created_at DESC`,
    )
    .all(projectId);
  res.json({ items });
});

router.post('/:projectId/invitations', (req, res) => {
  const projectId = id.parse(req.params.projectId);
  const data = inviteSchema.parse(req.body);
  const { project } = requireProjectRole(projectId, req.user.id, 'owner');
  const invitee = db.prepare('SELECT id, name, email FROM users WHERE email = ?').get(data.email);
  if (!invitee) throw new HttpError(404, 'USER_NOT_FOUND', 'No registered user with this email');
  if (db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, invitee.id)) {
    throw new HttpError(409, 'ALREADY_MEMBER', 'This user is already a member of the project');
  }
  if (
    db
      .prepare("SELECT 1 FROM invitations WHERE project_id = ? AND invitee_id = ? AND status = 'pending'")
      .get(projectId, invitee.id)
  ) {
    throw new HttpError(409, 'INVITATION_EXISTS', 'This user already has a pending invitation');
  }
  const { lastInsertRowid } = db
    .prepare('INSERT INTO invitations (project_id, invitee_id, inviter_id, role) VALUES (?, ?, ?, ?)')
    .run(projectId, invitee.id, req.user.id, data.role);
  logActivity({
    projectId,
    userId: req.user.id,
    action: 'invitation.sent',
    details: `${invitee.email} as ${data.role}`,
  });
  emitToUser(invitee.id, 'invitation:new', { projectName: project.name, from: req.user.name });
  res.status(201).json({
    invitation: {
      id: Number(lastInsertRowid),
      role: data.role,
      status: 'pending',
      inviteeId: invitee.id,
      inviteeName: invitee.name,
      inviteeEmail: invitee.email,
    },
  });
});

// ---------- Columns ----------

router.post('/:projectId/columns', (req, res) => {
  const projectId = id.parse(req.params.projectId);
  const { name } = columnSchema.parse(req.body);
  requireProjectRole(projectId, req.user.id, 'member');
  const next = db
    .prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM board_columns WHERE project_id = ?')
    .get(projectId).p;
  const { lastInsertRowid } = db
    .prepare('INSERT INTO board_columns (project_id, name, position) VALUES (?, ?, ?)')
    .run(projectId, name, next);
  emitToProject(projectId, { type: 'column.created', by: req.user.id });
  res.status(201).json({ column: { id: Number(lastInsertRowid), name, position: next, tasks: [] } });
});

// ---------- Statistics (server-side aggregation) ----------

router.get('/:projectId/stats', (req, res) => {
  const projectId = id.parse(req.params.projectId);
  requireProjectRole(projectId, req.user.id, 'viewer');
  const doneId = doneColumnId(projectId);
  const byColumn = db
    .prepare(
      `SELECT c.id, c.name, COUNT(t.id) AS count
       FROM board_columns c LEFT JOIN tasks t ON t.column_id = c.id
       WHERE c.project_id = ? GROUP BY c.id ORDER BY c.position`,
    )
    .all(projectId);
  const byAssignee = db
    .prepare(
      `SELECT COALESCE(u.name, 'Не назначено') AS name, COUNT(*) AS count,
              SUM(CASE WHEN t.column_id = ? THEN 1 ELSE 0 END) AS done
       FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.project_id = ? GROUP BY t.assignee_id ORDER BY count DESC`,
    )
    .all(doneId, projectId);
  const totals = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN column_id = ? THEN 1 ELSE 0 END) AS done,
              SUM(CASE WHEN due_date < date('now') AND column_id <> ? THEN 1 ELSE 0 END) AS overdue,
              SUM(CASE WHEN completed_at >= datetime('now', '-7 days') THEN 1 ELSE 0 END) AS completedThisWeek
       FROM tasks WHERE project_id = ?`,
    )
    .get(doneId, doneId, projectId);
  const byPriority = db
    .prepare('SELECT priority, COUNT(*) AS count FROM tasks WHERE project_id = ? GROUP BY priority')
    .all(projectId);
  res.json({
    totals: {
      total: totals.total,
      done: totals.done || 0,
      overdue: totals.overdue || 0,
      completedThisWeek: totals.completedThisWeek || 0,
    },
    byColumn,
    byAssignee,
    byPriority,
  });
});

export default router;
