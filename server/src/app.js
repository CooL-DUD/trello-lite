import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import { config } from './config.js';
import { errorHandler, notFound } from './errors.js';
import { originCheck, requireAuth } from './auth.js';
import { openapi } from './openapi.js';
import authRoutes from './routes/auth.js';
import projectRoutes from './routes/projects.js';
import invitationRoutes from './routes/invitations.js';
import columnRoutes from './routes/columns.js';
import taskRoutes from './routes/tasks.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  const api = express.Router();
  api.use(originCheck);
  api.get('/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));
  api.get('/openapi.json', (req, res) => res.json(openapi));
  api.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi));

  api.use('/auth', authRoutes);
  api.use('/projects', requireAuth, projectRoutes);
  api.use('/invitations', requireAuth, invitationRoutes);
  api.use('/columns', requireAuth, columnRoutes);
  api.use('/', requireAuth, taskRoutes);
  api.use((req, res, next) => next(notFound('Endpoint')));
  app.use('/api', api);

  // Production: serve the built Vue app from the same origin.
  if (fs.existsSync(config.clientDist)) {
    app.use(express.static(config.clientDist));
    app.use((req, res, next) => {
      if (req.method !== 'GET') return next();
      res.sendFile(path.join(config.clientDist, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
