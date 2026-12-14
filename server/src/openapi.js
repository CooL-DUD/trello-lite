// OpenAPI 3 description served at /api/docs (Swagger UI) and /api/openapi.json.

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema) => ({ content: { 'application/json': { schema } } });
const err = { description: 'Error', ...json(ref('Error')) };

const pathParam = (name) => ({ name, in: 'path', required: true, schema: { type: 'integer' } });

function op(tag, summary, { params = [], body, ok = 200, okSchema, auth = true, extra = {} } = {}) {
  const o = {
    tags: [tag],
    summary,
    parameters: params,
    responses: {
      [ok]: okSchema ? { description: 'OK', ...json(okSchema) } : { description: 'OK' },
      400: err,
      ...(auth ? { 401: err, 403: err, 404: err } : {}),
      ...extra,
    },
  };
  if (body) o.requestBody = { required: true, ...json(body) };
  if (!auth) o.security = [];
  return o;
}

const obj = (props, required = []) => ({ type: 'object', properties: props, required });
const str = { type: 'string' };
const int = { type: 'integer' };
const P = pathParam('projectId');
const T = pathParam('taskId');

export const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'Trello Lite API',
    version: '1.0.0',
    description:
      'REST API of the Trello Lite board. Authentication: httpOnly cookie `token` set by /auth/login or /auth/register. ' +
      'All errors have the shape `{ error: { code, message, details? } }`. Real-time events are delivered over Socket.IO (see README).',
  },
  servers: [{ url: '/api' }],
  components: {
    securitySchemes: { cookieAuth: { type: 'apiKey', in: 'cookie', name: 'token' } },
    schemas: {
      Error: obj({
        error: obj({ code: str, message: str, details: { type: 'array', items: obj({ path: str, message: str }) } }),
      }),
      User: obj({ id: int, email: str, name: str }),
      Project: obj({
        id: int,
        name: str,
        description: str,
        ownerId: int,
        archived: { type: 'boolean' },
        role: { type: 'string', enum: ['owner', 'member', 'viewer'] },
      }),
      Task: obj({
        id: int,
        projectId: int,
        columnId: int,
        title: str,
        description: str,
        assigneeId: { type: 'integer', nullable: true },
        assigneeName: { type: 'string', nullable: true },
        dueDate: { type: 'string', format: 'date', nullable: true },
        priority: { type: 'string', enum: ['low', 'medium', 'high'] },
        position: int,
        version: int,
        commentCount: int,
      }),
    },
  },
  security: [{ cookieAuth: [] }],
  paths: {
    '/health': { get: op('System', 'Health check', { auth: false }) },
    '/auth/register': {
      post: op('Auth', 'Register and log in', {
        auth: false,
        ok: 201,
        body: obj({ email: str, name: str, password: { type: 'string', minLength: 8 } }, ['email', 'name', 'password']),
        okSchema: obj({ user: ref('User') }),
        extra: { 409: err },
      }),
    },
    '/auth/login': {
      post: op('Auth', 'Log in (rate limited)', {
        auth: false,
        body: obj({ email: str, password: str }, ['email', 'password']),
        okSchema: obj({ user: ref('User') }),
        extra: { 401: err, 429: err },
      }),
    },
    '/auth/logout': { post: op('Auth', 'Log out (clears cookie)', { ok: 204 }) },
    '/auth/me': {
      get: op('Auth', 'Current user', { okSchema: obj({ user: ref('User') }) }),
      patch: op('Auth', 'Update name / change password', {
        body: obj({ name: str, currentPassword: str, newPassword: str }),
      }),
    },
    '/projects': {
      get: op('Projects', 'My projects', { params: [{ name: 'archived', in: 'query', schema: { type: 'boolean' } }] }),
      post: op('Projects', 'Create project (with 3 default columns)', {
        ok: 201,
        body: obj({ name: str, description: str }, ['name']),
      }),
    },
    '/projects/{projectId}': {
      get: op('Projects', 'Project with board (columns + tasks) and members', { params: [P] }),
      patch: op('Projects', 'Update / archive project (owner)', {
        params: [P],
        body: obj({ name: str, description: str, archived: { type: 'boolean' } }),
      }),
      delete: op('Projects', 'Delete project (owner)', { params: [P], ok: 204 }),
    },
    '/projects/{projectId}/members': { get: op('Members', 'List members', { params: [P] }) },
    '/projects/{projectId}/members/{userId}': {
      patch: op('Members', 'Change member role (owner)', {
        params: [P, pathParam('userId')],
        body: obj({ role: { type: 'string', enum: ['member', 'viewer'] } }, ['role']),
      }),
      delete: op('Members', 'Remove member (owner) or leave project (self)', {
        params: [P, pathParam('userId')],
        ok: 204,
      }),
    },
    '/projects/{projectId}/invitations': {
      get: op('Invitations', 'Pending invitations of the project (owner)', { params: [P] }),
      post: op('Invitations', 'Invite a registered user by email (owner)', {
        params: [P],
        ok: 201,
        body: obj({ email: str, role: { type: 'string', enum: ['member', 'viewer'] } }, ['email']),
        extra: { 409: err },
      }),
    },
    '/invitations': { get: op('Invitations', 'My pending invitations') },
    '/invitations/{invitationId}/accept': {
      post: op('Invitations', 'Accept invitation', { params: [pathParam('invitationId')], extra: { 409: err } }),
    },
    '/invitations/{invitationId}/decline': {
      post: op('Invitations', 'Decline invitation', { params: [pathParam('invitationId')], ok: 204 }),
    },
    '/invitations/{invitationId}': {
      delete: op('Invitations', 'Revoke invitation (owner)', { params: [pathParam('invitationId')], ok: 204 }),
    },
    '/projects/{projectId}/columns': {
      post: op('Board', 'Add column (member)', { params: [P], ok: 201, body: obj({ name: str }, ['name']) }),
    },
    '/columns/{columnId}': {
      patch: op('Board', 'Rename column (member)', {
        params: [pathParam('columnId')],
        body: obj({ name: str }, ['name']),
      }),
      delete: op('Board', 'Delete empty column (member)', {
        params: [pathParam('columnId')],
        ok: 204,
        extra: { 409: err },
      }),
    },
    '/projects/{projectId}/tasks': {
      post: op('Tasks', 'Create task (member)', {
        params: [P],
        ok: 201,
        body: obj(
          {
            columnId: int,
            title: str,
            description: str,
            assigneeId: int,
            dueDate: { type: 'string', format: 'date' },
            priority: str,
          },
          ['columnId', 'title'],
        ),
        okSchema: obj({ task: ref('Task') }),
      }),
    },
    '/tasks/{taskId}': {
      get: op('Tasks', 'Task with comments and activity log', { params: [T] }),
      patch: op('Tasks', 'Update task (member). Requires current `version`; returns 409 on conflict', {
        params: [T],
        body: obj({ version: int, title: str, description: str, assigneeId: int, dueDate: str, priority: str }, [
          'version',
        ]),
        okSchema: obj({ task: ref('Task') }),
        extra: { 409: err },
      }),
      delete: op('Tasks', 'Delete task (member)', { params: [T], ok: 204 }),
    },
    '/tasks/{taskId}/move': {
      post: op('Tasks', 'Move task to column/position (drag & drop). 409 on version conflict', {
        params: [T],
        body: obj({ version: int, columnId: int, index: int }, ['version', 'columnId', 'index']),
        extra: { 409: err },
      }),
    },
    '/tasks/{taskId}/comments': {
      post: op('Comments', 'Add comment (member)', { params: [T], ok: 201, body: obj({ body: str }, ['body']) }),
    },
    '/comments/{commentId}': {
      delete: op('Comments', 'Delete own comment', { params: [pathParam('commentId')], ok: 204 }),
    },
    '/me/tasks': {
      get: op('Tasks', 'Tasks assigned to me across projects (search + pagination)', {
        params: [
          { name: 'q', in: 'query', schema: str },
          { name: 'page', in: 'query', schema: int },
          { name: 'limit', in: 'query', schema: int },
        ],
      }),
    },
    '/projects/{projectId}/stats': {
      get: op('Stats', 'Project statistics (server-side aggregation)', { params: [P] }),
    },
  },
};
