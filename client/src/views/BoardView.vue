<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api.js';
import { socket } from '../socket.js';
import { useAuthStore } from '../stores/auth.js';
import StateView from '../components/StateView.vue';
import TaskModal from '../components/TaskModal.vue';
import { initials } from '../utils.js';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const projectId = Number(route.params.id);

const project = ref(null);
const columns = ref([]);
const members = ref([]);
const loading = ref(true);
const error = ref('');
const banner = ref('');
const online = ref([]);
const openTaskId = ref(null);
const newTitles = reactive({});
const newColumn = ref('');
const filters = reactive({ q: '', assignee: '', priority: '', overdue: false });

const today = new Date().toISOString().slice(0, 10);
const canEdit = computed(() => project.value && project.value.role !== 'viewer' && !project.value.archived);
const isOwner = computed(() => project.value?.role === 'owner');
const filtersActive = computed(() => filters.q || filters.assignee || filters.priority || filters.overdue);
const PRIORITY = { low: 'низкий', medium: 'средний', high: 'высокий' };
const ROLE = { owner: 'владелец', member: 'участник', viewer: 'наблюдатель' };

function showBanner(text) {
  banner.value = text;
  setTimeout(() => banner.value === text && (banner.value = ''), 6000);
}

async function load({ silent = false } = {}) {
  if (!silent) loading.value = true;
  try {
    const data = await api(`/projects/${projectId}`);
    project.value = data.project;
    columns.value = data.columns;
    members.value = data.members;
    error.value = '';
  } catch (e) {
    error.value = e.status === 404 ? 'Проект не найден или у вас нет к нему доступа' : e.message;
  } finally {
    loading.value = false;
  }
}

// ---------- Filters ----------
const isOverdue = (t, col) => t.dueDate && t.dueDate < today && col.id !== columns.value.at(-1)?.id;
function visible(col) {
  const q = filters.q.toLowerCase();
  return col.tasks.filter(
    (t) =>
      (!q || t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q)) &&
      (!filters.assignee || String(t.assigneeId ?? 'none') === filters.assignee) &&
      (!filters.priority || t.priority === filters.priority) &&
      (!filters.overdue || isOverdue(t, col)),
  );
}
function resetFilters() {
  Object.assign(filters, { q: '', assignee: '', priority: '', overdue: false });
}

// ---------- Drag & drop with optimistic UI ----------
const drag = reactive({ taskId: null, target: null }); // target: { colId, index }
let reloadPending = false;
const dndEnabled = computed(() => canEdit.value && !filtersActive.value);

function onDragStart(task, e) {
  if (!dndEnabled.value) return e.preventDefault();
  drag.taskId = task.id;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', String(task.id));
}
function onDragOverCard(col, index, e) {
  if (!drag.taskId) return;
  const rect = e.currentTarget.getBoundingClientRect();
  drag.target = { colId: col.id, index: e.clientY > rect.top + rect.height / 2 ? index + 1 : index };
}
function onDragOverList(col, e) {
  if (!drag.taskId) return;
  if (e.target === e.currentTarget) drag.target = { colId: col.id, index: col.tasks.length };
}
function onDragEnd() {
  drag.taskId = null;
  drag.target = null;
  if (reloadPending) {
    reloadPending = false;
    load({ silent: true });
  }
}
function onDrop(col) {
  if (!drag.taskId) return;
  const index = drag.target?.colId === col.id ? drag.target.index : col.tasks.length;
  moveTask(drag.taskId, col.id, index);
  onDragEnd();
}

async function moveTask(taskId, toColId, index) {
  const snapshot = JSON.parse(JSON.stringify(columns.value));
  const from = columns.value.find((c) => c.tasks.some((t) => t.id === taskId));
  const to = columns.value.find((c) => c.id === toColId);
  const fromIndex = from.tasks.findIndex((t) => t.id === taskId);
  if (from === to && (index === fromIndex || index === fromIndex + 1)) return; // dropped in place
  const [task] = from.tasks.splice(fromIndex, 1);
  if (from === to && fromIndex < index) index -= 1;
  to.tasks.splice(index, 0, task); // optimistic: UI updates immediately

  try {
    const res = await api(`/tasks/${taskId}/move`, {
      method: 'POST',
      body: { version: task.version, columnId: toColId, index },
    });
    Object.assign(task, res.task);
  } catch (e) {
    columns.value = snapshot; // rollback
    showBanner(e.message);
    if (e.code === 'VERSION_CONFLICT') load({ silent: true });
  }
}

// ---------- Tasks & columns ----------
async function addTask(col) {
  const title = (newTitles[col.id] || '').trim();
  if (!title) return;
  try {
    const { task } = await api(`/projects/${projectId}/tasks`, { method: 'POST', body: { columnId: col.id, title } });
    if (!col.tasks.some((t) => t.id === task.id)) col.tasks.push(task);
    newTitles[col.id] = '';
  } catch (e) {
    showBanner(e.message);
  }
}
async function addColumn() {
  if (!newColumn.value.trim()) return;
  try {
    const { column } = await api(`/projects/${projectId}/columns`, { method: 'POST', body: { name: newColumn.value } });
    if (!columns.value.some((c) => c.id === column.id)) columns.value.push(column);
    newColumn.value = '';
  } catch (e) {
    showBanner(e.message);
  }
}
async function renameColumn(col) {
  const name = prompt('Новое название колонки', col.name)?.trim();
  if (!name || name === col.name) return;
  try {
    await api(`/columns/${col.id}`, { method: 'PATCH', body: { name } });
    col.name = name;
  } catch (e) {
    showBanner(e.message);
  }
}
async function deleteColumn(col) {
  if (!confirm(`Удалить колонку «${col.name}»?`)) return;
  try {
    await api(`/columns/${col.id}`, { method: 'DELETE' });
    columns.value = columns.value.filter((c) => c.id !== col.id);
  } catch (e) {
    showBanner(e.message);
  }
}

// ---------- Real-time ----------
let reloadTimer = null;
function scheduleReload() {
  if (drag.taskId) return (reloadPending = true); // do not disturb an active drag
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => load({ silent: true }), 150);
}
function join() {
  socket.emit('project:join', projectId, (res) => {
    if (!res?.ok) showBanner('Не удалось подписаться на онлайн-обновления');
  });
}
function onChanged(p) {
  if (p.projectId !== projectId) return;
  if (p.type === 'project.deleted') {
    alert('Проект был удалён владельцем');
    return router.push('/projects');
  }
  if (p.type === 'members.changed' && p.removedUserId === auth.user.id) {
    alert('Вас исключили из проекта');
    return router.push('/projects');
  }
  scheduleReload();
}
function onPresence(p) {
  if (p.projectId === projectId) online.value = p.users;
}
function onReconnect() {
  join();
  load({ silent: true }); // catch up on everything missed while offline
}

onMounted(async () => {
  await load();
  socket.on('project:changed', onChanged);
  socket.on('presence', onPresence);
  socket.on('connect', onReconnect);
  if (socket.connected) join();
});
onBeforeUnmount(() => {
  socket.emit('project:leave');
  socket.off('project:changed', onChanged);
  socket.off('presence', onPresence);
  socket.off('connect', onReconnect);
  clearTimeout(reloadTimer);
});

function onTaskUpdated(task) {
  for (const c of columns.value) {
    const i = c.tasks.findIndex((t) => t.id === task.id);
    if (i !== -1) {
      if (c.id === task.columnId) c.tasks[i] = { ...c.tasks[i], ...task };
      else load({ silent: true });
      return;
    }
  }
}
function onTaskDeleted(id) {
  for (const c of columns.value) c.tasks = c.tasks.filter((t) => t.id !== id);
  openTaskId.value = null;
}
</script>

<template>
  <StateView :loading="loading" :error="error" @retry="load">
    <template v-if="project">
      <div class="page-head board-head">
        <div>
          <h1>{{ project.name }} <span v-if="project.archived" class="pill warn">в архиве</span></h1>
          <p class="muted">Ваша роль: {{ ROLE[project.role] }}</p>
        </div>
        <div class="online" aria-label="Сейчас на доске">
          <span v-for="u in online" :key="u.id" class="avatar" :title="u.name">{{ initials(u.name) }}</span>
        </div>
        <nav class="head-links">
          <RouterLink class="btn" :to="`/projects/${projectId}/stats`">Статистика</RouterLink>
          <RouterLink class="btn" :to="`/projects/${projectId}/settings`">{{
            isOwner ? 'Настройки' : 'Участники'
          }}</RouterLink>
        </nav>
      </div>

      <div v-if="banner" class="banner" role="alert">{{ banner }}</div>

      <div class="filters card">
        <input v-model="filters.q" type="search" placeholder="Поиск задач…" aria-label="Поиск задач" />
        <select v-model="filters.assignee" aria-label="Исполнитель">
          <option value="">Все исполнители</option>
          <option value="none">Не назначено</option>
          <option v-for="m in members" :key="m.id" :value="String(m.id)">{{ m.name }}</option>
        </select>
        <select v-model="filters.priority" aria-label="Приоритет">
          <option value="">Любой приоритет</option>
          <option v-for="(label, key) in PRIORITY" :key="key" :value="key">{{ label }}</option>
        </select>
        <label class="check"><input v-model="filters.overdue" type="checkbox" /> Просроченные</label>
        <button v-if="filtersActive" class="btn small" @click="resetFilters">Сбросить</button>
        <span v-if="filtersActive && canEdit" class="muted small">Перетаскивание отключено, пока включены фильтры</span>
      </div>

      <div class="board">
        <section
          v-for="col in columns"
          :key="col.id"
          class="column"
          :aria-label="`Колонка ${col.name}`"
          @dragover.prevent
          @drop.prevent="onDrop(col)"
        >
          <header class="column-head">
            <h2>
              {{ col.name }} <span class="count">{{ col.tasks.length }}</span>
            </h2>
            <span v-if="canEdit" class="column-actions">
              <button class="icon" title="Переименовать" aria-label="Переименовать колонку" @click="renameColumn(col)">
                ✎
              </button>
              <button class="icon" title="Удалить" aria-label="Удалить колонку" @click="deleteColumn(col)">✕</button>
            </span>
          </header>

          <ul
            class="task-list"
            :class="{ 'drop-end': drag.target?.colId === col.id && drag.target.index >= col.tasks.length }"
            @dragover.prevent="onDragOverList(col, $event)"
          >
            <li
              v-for="(task, i) in visible(col)"
              :key="task.id"
              class="task-card"
              :class="{
                dragging: drag.taskId === task.id,
                'drop-before': drag.target?.colId === col.id && drag.target.index === i,
                overdue: isOverdue(task, col),
              }"
              :draggable="dndEnabled"
              tabindex="0"
              @dragstart="onDragStart(task, $event)"
              @dragend="onDragEnd"
              @dragover.prevent.stop="onDragOverCard(col, i, $event)"
              @click="openTaskId = task.id"
              @keydown.enter="openTaskId = task.id"
            >
              <p class="task-title">{{ task.title }}</p>
              <p class="task-meta">
                <span class="prio" :class="task.priority">{{ PRIORITY[task.priority] }}</span>
                <span v-if="task.dueDate" class="due">📅 {{ task.dueDate }}</span>
                <span v-if="task.commentCount">💬 {{ task.commentCount }}</span>
                <span v-if="task.assigneeName" class="avatar small" :title="task.assigneeName">{{
                  initials(task.assigneeName)
                }}</span>
              </p>
            </li>
            <li v-if="!visible(col).length" class="empty-col">Нет задач</li>
          </ul>

          <form v-if="canEdit" class="add-task" @submit.prevent="addTask(col)">
            <input
              v-model="newTitles[col.id]"
              placeholder="+ Новая задача"
              maxlength="200"
              :aria-label="`Новая задача в колонке ${col.name}`"
            />
          </form>
        </section>

        <form v-if="canEdit" class="column add-column" @submit.prevent="addColumn">
          <input
            v-model="newColumn"
            placeholder="+ Добавить колонку"
            maxlength="60"
            aria-label="Название новой колонки"
          />
          <button class="btn small" :disabled="!newColumn.trim()">Добавить</button>
        </form>
      </div>

      <TaskModal
        v-if="openTaskId"
        :task-id="openTaskId"
        :members="members"
        :columns="columns"
        :can-edit="canEdit"
        @close="openTaskId = null"
        @updated="onTaskUpdated"
        @deleted="onTaskDeleted"
        @move="(t, colId) => moveTask(t.id, colId, columns.find((c) => c.id === colId).tasks.length)"
      />
    </template>
  </StateView>
</template>
