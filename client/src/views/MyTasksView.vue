<script setup>
import { onMounted, ref, watch } from 'vue';
import { api } from '../api.js';
import StateView from '../components/StateView.vue';

const items = ref([]);
const page = ref(1);
const pages = ref(1);
const total = ref(0);
const q = ref('');
const loading = ref(true);
const error = ref('');
const today = new Date().toISOString().slice(0, 10);
const PRIORITY = { low: 'низкий', medium: 'средний', high: 'высокий' };

async function load() {
  loading.value = true;
  try {
    const params = new URLSearchParams({ page: page.value, limit: 10, q: q.value });
    const data = await api(`/me/tasks?${params}`);
    items.value = data.items;
    pages.value = data.pages;
    total.value = data.total;
    error.value = '';
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}

let timer;
watch(q, () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    page.value = 1;
    load();
  }, 300); // debounce search requests
});
watch(page, load);
onMounted(load);
</script>

<template>
  <div class="page-head">
    <h1>
      Мои задачи <span class="muted">({{ total }})</span>
    </h1>
    <input v-model="q" type="search" placeholder="Поиск по моим задачам…" aria-label="Поиск" />
  </div>
  <StateView
    :loading="loading"
    :error="error"
    :empty="!items.length"
    :empty-text="q ? 'Ничего не найдено' : 'На вас не назначено задач'"
    @retry="load"
  >
    <table class="table card">
      <thead>
        <tr>
          <th>Задача</th>
          <th>Проект</th>
          <th>Колонка</th>
          <th>Приоритет</th>
          <th>Срок</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="t in items" :key="t.id">
          <td>
            <RouterLink :to="`/projects/${t.projectId}`">{{ t.title }}</RouterLink>
          </td>
          <td>{{ t.projectName }}</td>
          <td>{{ t.columnName }}</td>
          <td>
            <span class="prio" :class="t.priority">{{ PRIORITY[t.priority] }}</span>
          </td>
          <td :class="{ 'text-danger': t.dueDate && t.dueDate < today && !t.completedAt }">{{ t.dueDate || '—' }}</td>
        </tr>
      </tbody>
    </table>
    <nav class="pager" aria-label="Страницы">
      <button class="btn small" :disabled="page <= 1" @click="page--">← Назад</button>
      <span>Страница {{ page }} из {{ pages }}</span>
      <button class="btn small" :disabled="page >= pages" @click="page++">Вперёд →</button>
    </nav>
  </StateView>
</template>
