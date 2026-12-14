# Архитектура

Диаграммы написаны на Mermaid: GitHub отображает их прямо на странице файла.

## Контекст

```mermaid
flowchart LR
  owner([Владелец]) --> app
  member([Участник]) --> app
  viewer([Наблюдатель]) --> app
  app[Trello Lite<br/>веб-приложение] --> db[(SQLite)]
```

## Компоненты

```mermaid
flowchart TB
  subgraph Browser["Браузер — Vue 3 SPA"]
    views[Views: Board, Projects,<br/>Settings, Stats, MyTasks…]
    stores[Pinia stores<br/>auth, invites]
    apiClient[api.js<br/>fetch + ошибки]
    sock[socket.js<br/>Socket.IO client]
    views --> stores --> apiClient
    views --> apiClient
    views --> sock
  end

  subgraph Server["Node.js — один процесс"]
    mw[Middleware: helmet, json,<br/>cookie, originCheck, requireAuth]
    routes[Routes: auth, projects,<br/>invitations, columns, tasks]
    access[access.js<br/>проверка ролей]
    rt[realtime.js<br/>комнаты, presence]
    err[errorHandler]
    dbm[db.js<br/>node:sqlite]
    mw --> routes --> access --> dbm
    routes --> rt
    routes --> err
    rt --> access
  end

  apiClient -- "REST /api (JSON, cookie)" --> mw
  sock -- "WebSocket /socket.io" --> rt
  dbm --> file[(data/app.db)]
```

**Слои сервера:**

- **middleware** — безопасность (helmet, проверка Origin), парсинг, аутентификация;
- **routes** — валидация входа (Zod), бизнес-логика, SQL-запросы;
- **access.js** — единая точка авторизации: роль пользователя в проекте и минимально нужная роль;
- **realtime.js** — WebSocket-сервер, разделяющий с REST одну и ту же cookie-аутентификацию и проверку ролей;
- **errors.js** — все ошибки превращаются в единый JSON-формат.

## Развёртывание

```mermaid
flowchart LR
  subgraph Dev["Разработка: npm run dev"]
    vite["Vite :5173<br/>Vue + HMR"] -- "proxy /api, /socket.io" --> api1["Node :3000<br/>Express + Socket.IO"]
    api1 --> db1[(app.db)]
  end
  subgraph Prod["Продакшн: npm run build && npm start"]
    node["Node :3000<br/>API + WebSocket + статика client/dist"] --> db2[(app.db)]
  end
```

И в разработке, и в продакшне браузер видит **один origin**, поэтому CORS не нужен, а cookie с `SameSite=Lax` работает без исключений. Проверка работоспособности: `GET /api/health`.

## Модель данных

```mermaid
erDiagram
  users ||--o{ project_members : "состоит в"
  projects ||--o{ project_members : "имеет"
  users ||--o{ projects : "владеет"
  projects ||--o{ board_columns : "содержит"
  board_columns ||--o{ tasks : "содержит"
  projects ||--o{ tasks : "включает"
  users |o--o{ tasks : "исполнитель"
  tasks ||--o{ comments : "имеет"
  users ||--o{ comments : "пишет"
  projects ||--o{ invitations : "рассылает"
  users ||--o{ invitations : "приглашён"
  projects ||--o{ activity : "журнал"
  tasks |o--o{ activity : "история"

  users {
    int id PK
    text email UK
    text name
    text password_hash
  }
  projects {
    int id PK
    text name
    text description
    int owner_id FK
    int archived
  }
  project_members {
    int project_id PK,FK
    int user_id PK,FK
    text role "owner | member | viewer"
  }
  invitations {
    int id PK
    int project_id FK
    int invitee_id FK
    int inviter_id FK
    text role
    text status "pending | accepted | declined | revoked"
  }
  board_columns {
    int id PK
    int project_id FK
    text name
    int position
  }
  tasks {
    int id PK
    int project_id FK
    int column_id FK
    text title
    int assignee_id FK
    text due_date
    text priority
    int position
    int version
    text completed_at
  }
  comments {
    int id PK
    int task_id FK
    int user_id FK
    text body
  }
  activity {
    int id PK
    int project_id FK
    int task_id FK
    int user_id FK
    text action
    text details
  }
```

**Ограничения:** `UNIQUE(email)`, составной первичный ключ участника `(project_id, user_id)`, `CHECK` на роли, статусы и приоритеты, внешние ключи с `ON DELETE CASCADE` или `SET NULL`.

**Индексы:** под доску (`tasks(project_id, column_id, position)`), «мои задачи» (`tasks(assignee_id)`), комментарии, журнал, приглашения и участников. Их эффект измерен в [performance.md](performance.md).

Схема создаётся скриптом [`server/src/schema.sql`](../server/src/schema.sql) при старте сервера, демо-данные — скриптом `npm run seed`.

## Путь запроса: перетаскивание карточки

```mermaid
sequenceDiagram
  participant A as Браузер A (Bob)
  participant S as Сервер
  participant DB as SQLite
  participant B as Браузер B (Alice)
  A->>A: карточка сразу переносится (optimistic UI)
  A->>S: POST /api/tasks/4/move {columnId, index, version: 3}
  S->>S: requireAuth (JWT cookie) → requireProjectRole(member)
  S->>DB: BEGIN, UPDATE tasks … WHERE id=4 AND version=3
  alt версия устарела (0 строк)
    S-->>A: 409 VERSION_CONFLICT + актуальная задача
    A->>A: откат карточки, сообщение, перезагрузка доски
  else ок
    S->>DB: пересчёт position, запись в activity, COMMIT
    S-->>A: 200 {task (version 4)}
    S-)B: socket 'project:changed' {type: task.moved}
    B->>S: GET /api/projects/1
    S-->>B: актуальная доска
  end
```

## Real-time

- Подключение Socket.IO аутентифицируется той же httpOnly cookie, что и REST.
- Клиент вызывает `project:join`. Сервер проверяет членство в проекте и добавляет сокет в комнату `project:{id}`. Посторонний получает отказ.
- Каждый пользователь также находится в личной комнате `user:{id}`, через неё приходят приглашения.
- Сервер рассылает событие `project:changed {type, taskId, by}`, и клиенты перезагружают доску (с debounce 150 мс). Обоснование — в ADR-6.
- Presence: сервер хранит в памяти, какие пользователи открыли доску, и рассылает событие `presence`.
- Переподключение: Socket.IO-клиент переподключается автоматически. По событию `connect` клиент заново входит в комнату и догружает доску, поэтому изменения, пропущенные во время обрыва, не теряются.
