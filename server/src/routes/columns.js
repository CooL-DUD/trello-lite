import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { HttpError } from '../errors.js';
import { columnProjectId, requireProjectRole } from '../access.js';
import { emitToProject } from '../realtime.js';

const router = Router();
const id = z.coerce.number().int().positive();
const updateSchema = z.object({ name: z.string().trim().min(1).max(60) });

router.patch('/:columnId', (req, res) => {
  const columnId = id.parse(req.params.columnId);
  const { name } = updateSchema.parse(req.body);
  const projectId = columnProjectId(columnId);
  requireProjectRole(projectId, req.user.id, 'member');
  db.prepare('UPDATE board_columns SET name = ? WHERE id = ?').run(name, columnId);
  emitToProject(projectId, { type: 'column.updated', by: req.user.id });
  res.json({ column: db.prepare('SELECT id, name, position FROM board_columns WHERE id = ?').get(columnId) });
});

router.delete('/:columnId', (req, res) => {
  const columnId = id.parse(req.params.columnId);
  const projectId = columnProjectId(columnId);
  requireProjectRole(projectId, req.user.id, 'member');
  if (db.prepare('SELECT 1 FROM tasks WHERE column_id = ? LIMIT 1').get(columnId)) {
    throw new HttpError(409, 'COLUMN_NOT_EMPTY', 'Move or delete the tasks in this column first');
  }
  if (db.prepare('SELECT COUNT(*) AS n FROM board_columns WHERE project_id = ?').get(projectId).n <= 1) {
    throw new HttpError(409, 'LAST_COLUMN', 'A board must have at least one column');
  }
  db.prepare('DELETE FROM board_columns WHERE id = ?').run(columnId);
  emitToProject(projectId, { type: 'column.deleted', by: req.user.id });
  res.status(204).end();
});

export default router;
