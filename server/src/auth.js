import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { db } from './db.js';
import { HttpError } from './errors.js';

const COOKIE = 'token';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function setAuthCookie(res, userId) {
  const token = jwt.sign({ sub: String(userId) }, config.jwtSecret, { expiresIn: '7d' });
  res.cookie(COOKIE, token, {
    httpOnly: true, // not readable from JS -> XSS cannot steal it
    sameSite: 'lax', // not sent on cross-site POST/PATCH/DELETE -> CSRF protection
    secure: config.isProd,
    maxAge: MAX_AGE_MS,
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'lax', secure: config.isProd });
}

/** Returns the user for a JWT, or null if the token is invalid/expired/user deleted. */
export function userFromToken(token) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    return db.prepare('SELECT id, email, name FROM users WHERE id = ?').get(Number(payload.sub)) || null;
  } catch {
    return null;
  }
}

export function requireAuth(req, res, next) {
  const user = userFromToken(req.cookies?.[COOKIE]);
  if (!user) return next(new HttpError(401, 'UNAUTHENTICATED', 'Login required'));
  req.user = user;
  next();
}

/**
 * Extra CSRF defence: state-changing requests coming from a browser must have
 * an Origin from the allow-list (SameSite=Lax cookie is the first line).
 */
export function originCheck(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (origin && !config.clientOrigins.includes(origin)) {
    return next(new HttpError(403, 'BAD_ORIGIN', 'Request origin is not allowed'));
  }
  next();
}

export function parseCookieHeader(header = '') {
  return Object.fromEntries(
    header
      .split(';')
      .map((p) => p.trim().split('='))
      .filter(([k, v]) => k && v)
      .map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]),
  );
}

export const AUTH_COOKIE = COOKIE;
