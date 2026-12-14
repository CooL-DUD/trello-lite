# Примеры API

Полная интерактивная документация — http://localhost:3000/api/docs (Swagger UI).

Базовый путь — `/api`. Аутентификация — cookie `token`, которую ставят `/auth/login` и `/auth/register`. Тело запросов и ответов — JSON.

## Вход

```http
POST /api/auth/login
Content-Type: application/json

{ "email": "bob@demo.kz", "password": "password123" }
```

```http
HTTP/1.1 200 OK
Set-Cookie: token=eyJhbGci...; Max-Age=604800; Path=/; HttpOnly; SameSite=Lax

{ "user": { "id": 2, "email": "bob@demo.kz", "name": "Bob (member)" } }
```

Ошибка валидации:

```json
HTTP/1.1 400 Bad Request
{ "error": { "code": "VALIDATION_ERROR", "message": "Invalid request data",
  "details": [{ "path": "email", "message": "Invalid email address" }] } }
```

## Доска проекта

```http
GET /api/projects/1
```

```json
{
  "project": { "id": 1, "name": "Diploma Website", "archived": false, "role": "member" },
  "columns": [
    {
      "id": 1,
      "name": "To Do",
      "position": 0,
      "tasks": [
        {
          "id": 1,
          "columnId": 1,
          "title": "Design login page",
          "assigneeId": 2,
          "assigneeName": "Bob (member)",
          "dueDate": "2026-12-16",
          "priority": "high",
          "position": 0,
          "version": 1,
          "commentCount": 0
        }
      ]
    }
  ],
  "members": [{ "id": 1, "name": "Alice (owner)", "email": "alice@demo.kz", "role": "owner" }]
}
```

## Создание задачи

```http
POST /api/projects/1/tasks
{ "columnId": 1, "title": "Написать отчёт", "priority": "high", "dueDate": "2026-12-20" }
```

`201 Created` → `{ "task": { "id": 7, "version": 1, ... } }`

## Перемещение задачи (drag & drop)

```http
POST /api/tasks/7/move
{ "columnId": 3, "index": 0, "version": 1 }
```

`200 OK` → `{ "task": { "id": 7, "columnId": 3, "position": 0, "version": 2, "completedAt": "..." } }`

## Конфликт версий

```http
PATCH /api/tasks/7
{ "version": 1, "title": "Старая версия" }
```

```json
HTTP/1.1 409 Conflict
{ "error": { "code": "VERSION_CONFLICT",
  "message": "The task was changed by someone else. Reload and try again.",
  "current": { "id": 7, "title": "Написать отчёт", "version": 2, ... } } }
```

## Приглашение

```http
POST /api/projects/1/invitations          (owner)
{ "email": "dave@demo.kz", "role": "member" }
```

`201` → `{ "invitation": { "id": 2, "status": "pending", ... } }`. Возможные ошибки: `404 USER_NOT_FOUND`, `409 ALREADY_MEMBER`, `409 INVITATION_EXISTS`.

```http
GET  /api/invitations                     (приглашённый: мои ожидающие)
POST /api/invitations/2/accept            → { "projectId": 1, "role": "member" }
POST /api/invitations/2/decline           → 204
DELETE /api/invitations/2                 (owner: отозвать) → 204
```

## Мои задачи

```http
GET /api/me/tasks?q=отчёт&page=1&limit=20
```

```json
{
  "items": [{ "id": 7, "title": "Написать отчёт", "projectName": "Diploma Website", "columnName": "Done" }],
  "page": 1,
  "limit": 20,
  "total": 1,
  "pages": 1
}
```

## Коды ответов

| Код             | Когда                                               |
| --------------- | --------------------------------------------------- |
| 200 / 201 / 204 | успех / создано / без тела                          |
| 400             | ошибка валидации, некорректный JSON                 |
| 401             | нет или истекла сессия                              |
| 403             | недостаточно прав или чужой Origin                  |
| 404             | ресурс не найден или нет доступа к проекту          |
| 409             | конфликт: версия, дубликат, архив, непустая колонка |
| 429             | слишком много попыток входа                         |

## WebSocket (Socket.IO, путь `/socket.io`)

| Направление              | Событие                                 | Данные                                 |
| ------------------------ | --------------------------------------- | -------------------------------------- |
| клиент → сервер          | `project:join`                          | `projectId`, ack `{ ok }`              |
| клиент → сервер          | `project:leave`                         | —                                      |
| сервер → комната проекта | `project:changed`                       | `{ projectId, type, taskId?, by }`     |
| сервер → комната проекта | `presence`                              | `{ projectId, users: [{ id, name }] }` |
| сервер → пользователь    | `invitation:new` / `invitation:revoked` | `{ projectName, from }` / `{ id }`     |
