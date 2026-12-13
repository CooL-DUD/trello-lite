import { Server } from 'socket.io';
import { config } from './config.js';
import { AUTH_COOKIE, parseCookieHeader, userFromToken } from './auth.js';
import { getRole } from './access.js';

let io = null;
/** projectId -> Map<userId, { id, name, sockets }> */
const presence = new Map();

function presenceList(projectId) {
  return [...(presence.get(projectId)?.values() || [])].map(({ id, name }) => ({ id, name }));
}

function leaveProject(socket) {
  const projectId = socket.data.projectId;
  if (!projectId) return;
  socket.leave(`project:${projectId}`);
  socket.data.projectId = null;
  const users = presence.get(projectId);
  const entry = users?.get(socket.data.user.id);
  if (entry) {
    entry.sockets -= 1;
    if (entry.sockets <= 0) users.delete(socket.data.user.id);
  }
  io.to(`project:${projectId}`).emit('presence', { projectId, users: presenceList(projectId) });
}

export function initRealtime(httpServer) {
  io = new Server(httpServer, { cors: { origin: config.clientOrigins, credentials: true } });

  // Authenticate the WebSocket handshake with the same httpOnly cookie as the REST API.
  io.use((socket, next) => {
    const token = parseCookieHeader(socket.handshake.headers.cookie)[AUTH_COOKIE];
    const user = userFromToken(token);
    if (!user) return next(new Error('unauthorized'));
    socket.data.user = user;
    next();
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join(`user:${user.id}`); // personal channel (invitations)

    socket.on('project:join', (projectId, ack) => {
      projectId = Number(projectId);
      // Authorization: only project members may subscribe to its events.
      if (!getRole(projectId, user.id)) return ack?.({ ok: false, error: 'FORBIDDEN' });
      leaveProject(socket);
      socket.join(`project:${projectId}`);
      socket.data.projectId = projectId;
      if (!presence.has(projectId)) presence.set(projectId, new Map());
      const users = presence.get(projectId);
      const entry = users.get(user.id) || { id: user.id, name: user.name, sockets: 0 };
      entry.sockets += 1;
      users.set(user.id, entry);
      io.to(`project:${projectId}`).emit('presence', { projectId, users: presenceList(projectId) });
      ack?.({ ok: true });
    });

    socket.on('project:leave', () => leaveProject(socket));
    socket.on('disconnect', () => leaveProject(socket));
  });

  return io;
}

export function emitToProject(projectId, payload) {
  io?.to(`project:${projectId}`).emit('project:changed', { projectId, ...payload });
}

export function emitToUser(userId, event, payload) {
  io?.to(`user:${userId}`).emit(event, payload);
}
