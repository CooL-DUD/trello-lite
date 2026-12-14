<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { api } from '../api.js';
import { socket } from '../socket.js';
import { useAuthStore } from '../stores/auth.js';
import StateView from './StateView.vue';
import { formatDateTime } from '../utils.js';

const props = defineProps({
  taskId: { type: Number, required: true },
  members: { type: Array, required: true },
  columns: { type: Array, required: true },
  canEdit: Boolean,
});
const emit = defineEmits(['close', 'updated', 'deleted', 'move']);
const auth = useAuthStore();

const task = ref(null);
const comments = ref([]);
const activity = ref([]);
const loading = ref(true);
const error = ref('');
const notice = ref('');
const saving = ref(false);
const form = reactive({ title: '', description: '', assigneeId: '', dueDate: '', priority: 'medium' });
const newComment = ref('');
const dialog = ref(null);

const ACTIONS = {
  'task.created': 'создал(а) задачу',
  'task.updated': 'изменил(а)',
  'task.moved': 'переместил(а)',
  'comment.added': 'оставил(а) комментарий',
};
const FIELD = {
  title: 'название',
  description: 'описание',
  assigneeId: 'исполнителя',
  dueDate: 'срок',
  priority: 'приоритет',
};

const dirty = computed(
  () =>
    task.value &&
    (form.title !== task.value.title ||
      form.description !== task.value.description ||
      String(form.assigneeId) !== String(task.value.assigneeId ?? '') ||
      form.dueDate !== (task.value.dueDate ?? '') ||
      form.priority !== task.value.priority),
);

function fillForm(t) {
  Object.assign(form, {
    title: t.title,
    description: t.description,
    assigneeId: t.assigneeId ?? '',
    dueDate: t.dueDate ?? '',
    priority: t.priority,
  });
}

async function load({ keepForm = false } = {}) {
  try {
    const data = await api(`/tasks/${props.taskId}`);
    task.value = data.task;
    comments.value = data.comments;
    activity.value = data.activity;
    if (!keepForm) fillForm(data.task);
    error.value = '';
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}

async function save() {
  if (!form.title.trim()) return (notice.value = 'Название не может быть пустым');
  saving.value = true;
  notice.value = '';
  try {
    const { task: updated } = await api(`/tasks/${props.taskId}`, {
      method: 'PATCH',
      body: {
        version: task.value.version, // optimistic locking
        title: form.title,
        description: form.description,
        assigneeId: form.assigneeId === '' ? null : Number(form.assigneeId),
        dueDate: form.dueDate || null,
        priority: form.priority,
      },
    });
    task.value = updated;
    fillForm(updated);
    emit('updated', updated);
    notice.value = 'Сохранено';
    load({ keepForm: true });
  } catch (e) {
    notice.value = e.message;
    if (e.code === 'VERSION_CONFLICT' && e.current) {
      task.value = e.current; // show the other person's version
      fillForm(e.current);
      emit('updated', e.current);
    }
  } finally {
    saving.value = false;
  }
}

async function remove() {
  if (!confirm('Удалить задачу безвозвратно?')) return;
  try {
    await api(`/tasks/${props.taskId}`, { method: 'DELETE' });
    emit('deleted', props.taskId);
  } catch (e) {
    notice.value = e.message;
  }
}

async function addComment() {
  if (!newComment.value.trim()) return;
  try {
    await api(`/tasks/${props.taskId}/comments`, { method: 'POST', body: { body: newComment.value } });
    newComment.value = '';
    load({ keepForm: true });
  } catch (e) {
    notice.value = e.message;
  }
}

async function deleteComment(c) {
  try {
    await api(`/comments/${c.id}`, { method: 'DELETE' });
    comments.value = comments.value.filter((x) => x.id !== c.id);
  } catch (e) {
    notice.value = e.message;
  }
}

function onMoveSelect(e) {
  const colId = Number(e.target.value);
  if (colId !== task.value.columnId) emit('move', task.value, colId);
}

// Live updates of this task from other users.
function onChanged(p) {
  if (p.taskId !== props.taskId) return;
  if (p.type === 'task.deleted') {
    alert('Эту задачу удалили');
    return emit('close');
  }
  if (dirty.value && p.by !== auth.user.id)
    notice.value = 'Задачу изменил другой участник. При сохранении может возникнуть конфликт.';
  load({ keepForm: dirty.value });
}
function onKey(e) {
  if (e.key === 'Escape') emit('close');
}

onMounted(async () => {
  socket.on('project:changed', onChanged);
  document.addEventListener('keydown', onKey);
  await load();
  await nextTick();
  dialog.value?.focus();
});
onBeforeUnmount(() => {
  socket.off('project:changed', onChanged);
  document.removeEventListener('keydown', onKey);
});

const describe = (a) => {
  if (a.action === 'task.updated')
    return `изменил(а) ${a.details
      .split(', ')
      .map((f) => FIELD[f] || f)
      .join(', ')}`;
  if (a.action === 'task.moved') return `переместил(а): ${a.details}`;
  return ACTIONS[a.action] || a.action;
};
</script>

<template>
  <div class="modal-backdrop" @click.self="emit('close')">
    <div ref="dialog" class="modal card" role="dialog" aria-modal="true" aria-labelledby="task-title" tabindex="-1">
      <button class="icon close" aria-label="Закрыть" @click="emit('close')">✕</button>
      <StateView :loading="loading" :error="error" @retry="load">
        <template v-if="task">
          <h2 id="task-title" class="sr-only">Задача {{ task.title }}</h2>
          <form class="task-form" @submit.prevent="save">
            <label>Название <input v-model="form.title" :disabled="!canEdit" maxlength="200" /></label>
            <label
              >Описание
              <textarea
                v-model="form.description"
                :disabled="!canEdit"
                rows="4"
                maxlength="5000"
                placeholder="Подробности задачи"
              ></textarea>
            </label>
            <div class="row">
              <label
                >Исполнитель
                <select v-model="form.assigneeId" :disabled="!canEdit">
                  <option value="">Не назначено</option>
                  <option v-for="m in members" :key="m.id" :value="m.id">{{ m.name }}</option>
                </select>
              </label>
              <label>Срок <input v-model="form.dueDate" type="date" :disabled="!canEdit" /></label>
              <label
                >Приоритет
                <select v-model="form.priority" :disabled="!canEdit">
                  <option value="low">низкий</option>
                  <option value="medium">средний</option>
                  <option value="high">высокий</option>
                </select>
              </label>
              <label
                >Колонка
                <select :value="task.columnId" :disabled="!canEdit" @change="onMoveSelect">
                  <option v-for="c in columns" :key="c.id" :value="c.id">{{ c.name }}</option>
                </select>
              </label>
            </div>
            <p v-if="notice" class="notice" role="status">{{ notice }}</p>
            <div v-if="canEdit" class="actions">
              <button class="btn primary" :disabled="saving || !dirty">
                {{ saving ? 'Сохраняем…' : 'Сохранить' }}
              </button>
              <button type="button" class="btn danger" @click="remove">Удалить задачу</button>
            </div>
          </form>

          <section class="comments">
            <h3>Комментарии ({{ comments.length }})</h3>
            <ul>
              <li v-for="c in comments" :key="c.id" class="comment">
                <strong>{{ c.userName }}</strong> <span class="muted small">{{ formatDateTime(c.createdAt) }}</span>
                <!-- Rendered as text (no v-html) => user input cannot inject scripts (XSS). -->
                <p>{{ c.body }}</p>
                <button v-if="c.userId === auth.user.id" class="link small" @click="deleteComment(c)">удалить</button>
              </li>
            </ul>
            <form v-if="canEdit" class="inline-form" @submit.prevent="addComment">
              <input
                v-model="newComment"
                placeholder="Написать комментарий…"
                maxlength="2000"
                aria-label="Новый комментарий"
              />
              <button class="btn" :disabled="!newComment.trim()">Отправить</button>
            </form>
          </section>

          <section class="activity">
            <h3>История изменений</h3>
            <ul>
              <li v-for="a in activity" :key="a.id" class="small">
                <span class="muted">{{ formatDateTime(a.createdAt) }}</span> —
                <strong>{{ a.userName || 'кто-то' }}</strong> {{ describe(a) }}
              </li>
            </ul>
          </section>
        </template>
      </StateView>
    </div>
  </div>
</template>
