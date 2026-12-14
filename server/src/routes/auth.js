import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { db } from '../db.js';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { clearAuthCookie, requireAuth, setAuthCookie } from '../auth.js';

const router = Router();

const email = z.string().trim().toLowerCase().email().max(254);
const password = z.string().min(8, 'Password must be at least 8 characters').max(128);
const name = z.string().trim().min(1).max(80);

const registerSchema = z.object({ email, name, password });
const loginSchema = z.object({ email, password: z.string().min(1).max(128) });
const updateMeSchema = z
  .object({ name: name.optional(), currentPassword: z.string().max(128).optional(), newPassword: password.optional() })
  .refine((d) => !d.newPassword || d.currentPassword, {
    message: 'currentPassword is required to set a new password',
    path: ['currentPassword'],
  });

// Brute-force protection for login/registration.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => config.isTest,
  handler: (req, res) =>
    res.status(429).json({ error: { code: 'TOO_MANY_REQUESTS', message: 'Too many attempts, try again later' } }),
});

router.post('/register', authLimiter, async (req, res) => {
  const data = registerSchema.parse(req.body);
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(data.email)) {
    throw new HttpError(409, 'EMAIL_TAKEN', 'This email is already registered');
  }
  const hash = await bcrypt.hash(data.password, 10);
  const { lastInsertRowid } = db
    .prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)')
    .run(data.email, data.name, hash);
  const user = { id: Number(lastInsertRowid), email: data.email, name: data.name };
  setAuthCookie(res, user.id);
  res.status(201).json({ user });
});

router.post('/login', authLimiter, async (req, res) => {
  const data = loginSchema.parse(req.body);
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(data.email);
  // Same error for "no user" and "wrong password" -> no user enumeration.
  if (!row || !(await bcrypt.compare(data.password, row.password_hash))) {
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Wrong email or password');
  }
  setAuthCookie(res, row.id);
  res.json({ user: { id: row.id, email: row.email, name: row.name } });
});

router.post('/logout', (req, res) => {
  clearAuthCookie(res);
  res.status(204).end();
});

router.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));

router.patch('/me', requireAuth, async (req, res) => {
  const data = updateMeSchema.parse(req.body);
  if (data.newPassword) {
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
    if (!(await bcrypt.compare(data.currentPassword, row.password_hash))) {
      throw new HttpError(400, 'WRONG_PASSWORD', 'Current password is incorrect');
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      await bcrypt.hash(data.newPassword, 10),
      req.user.id,
    );
  }
  if (data.name) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(data.name, req.user.id);
  const user = db.prepare('SELECT id, email, name FROM users WHERE id = ?').get(req.user.id);
  res.json({ user });
});

export default router;
