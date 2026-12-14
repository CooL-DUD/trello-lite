import { Router } from 'express';
import { z } from 'zod';
import { db, tx, logActivity } from '../db.js';
import { HttpError, notFound } from '../errors.js';
import { requireProjectRole } from '../access.js';
import { emitToProject, emitToUser } from '../realtime.js';

const router = Router();
const id = z.coerce.number().int().positive();

/** Pending invitations addressed to the current user. */
router.get('/', (req, res) => {
  const items = db
    .prepare(
      `SELECT i.id, i.role, i.created_at AS createdAt, p.id AS projectId, p.name AS projectName,
              u.name AS inviterName
       FROM invitations i
       JOIN projects p ON p.id = i.project_id
       JOIN users u ON u.id = i.inviter_id
       WHERE i.invitee_id = ? AND i.status = 'pending'
       ORDER BY i.created_at DESC`,
    )
    .all(req.user.id);
  res.json({ items });
});

function loadOwnPending(invitationId, userId) {
  const inv = db.prepare('SELECT * FROM invitations WHERE id = ?').get(invitationId);
  // Someone else's invitation looks exactly like a missing one.
  if (!inv || inv.invitee_id !== userId) throw notFound('Invitation');
  if (inv.status !== 'pending') throw new HttpError(409, 'INVITATION_CLOSED', `Invitation is already ${inv.status}`);
  return inv;
}

router.post('/:invitationId/accept', (req, res) => {
  const inv = loadOwnPending(id.parse(req.params.invitationId), req.user.id);
  tx(() => {
    db.prepare("UPDATE invitations SET status = 'accepted' WHERE id = ?").run(inv.id);
    db.prepare('INSERT OR IGNORE INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)').run(
      inv.project_id,
      req.user.id,
      inv.role,
    );
    logActivity({ projectId: inv.project_id, userId: req.user.id, action: 'invitation.accepted', details: inv.role });
  });
  emitToProject(inv.project_id, { type: 'members.changed', by: req.user.id });
  res.json({ projectId: inv.project_id, role: inv.role });
});

router.post('/:invitationId/decline', (req, res) => {
  const inv = loadOwnPending(id.parse(req.params.invitationId), req.user.id);
  db.prepare("UPDATE invitations SET status = 'declined' WHERE id = ?").run(inv.id);
  logActivity({ projectId: inv.project_id, userId: req.user.id, action: 'invitation.declined' });
  res.status(204).end();
});

/** Project owner revokes a pending invitation. */
router.delete('/:invitationId', (req, res) => {
  const inv = db.prepare('SELECT * FROM invitations WHERE id = ?').get(id.parse(req.params.invitationId));
  if (!inv) throw notFound('Invitation');
  requireProjectRole(inv.project_id, req.user.id, 'owner', { allowArchived: true });
  if (inv.status !== 'pending') throw new HttpError(409, 'INVITATION_CLOSED', `Invitation is already ${inv.status}`);
  db.prepare("UPDATE invitations SET status = 'revoked' WHERE id = ?").run(inv.id);
  emitToUser(inv.invitee_id, 'invitation:revoked', { id: inv.id });
  res.status(204).end();
});

export default router;
