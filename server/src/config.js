import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env.NODE_ENV || 'development';

function resolveDbPath(value) {
  if (value === ':memory:') return value;
  const p = path.resolve(serverRoot, value || 'data/app.db');
  fs.mkdirSync(path.dirname(p), { recursive: true });
  return p;
}

export const config = {
  env,
  isProd: env === 'production',
  isTest: env === 'test',
  port: Number(process.env.PORT) || 3000,
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-do-not-use-in-production',
  dbPath: resolveDbPath(process.env.DB_PATH),
  clientOrigins: (process.env.CLIENT_ORIGIN || 'http://localhost:5173,http://localhost:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  clientDist: path.resolve(serverRoot, '../client/dist'),
};

if (config.isProd && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production');
}
