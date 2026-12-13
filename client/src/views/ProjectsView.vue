<script setup>
import { onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '../api.js';
import StateView from '../components/StateView.vue';

const router = useRouter();
const projects = ref([]);
const loading = ref(true);
const error = ref('');
const showArchived = ref(false);
const form = reactive({ name: '', description: '' });
const formError = ref('');
const creating = ref(false);

const ROLE = { owner: 'владелец', member: 'участник', viewer: 'наблюдатель' };

async function load() {
  loading.value = true;
  error.value = '';
  try {
    projects.value = (await api(`/projects?archived=${showArchived.value}`)).items;
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}

async function create() {
  if (!form.name.trim()) return;
  creating.value = true;
  formError.value = '';
  try {
    const { project } = await api('/projects', { method: 'POST', body: { ...form } });
    router.push(`/projects/${project.id}`);
  } catch (e) {
    formError.value = e.message;
  } finally {
    creating.value = false;
  }
}

watch(showArchived, load);
onMounted(load);
</script>

<template>
  <div class="page-head">
    <h1>Мои проекты</h1>
    <label class="check"><input v-model="showArchived" type="checkbox" /> Показать архив</label>
  </div>

  <form class="card inline-form" @submit.prevent="create">
    <input v-model="form.name" placeholder="Название нового проекта" maxlength="100" aria-label="Название проекта" />
    <input v-model="form.description" placeholder="Описание (необязательно)" maxlength="1000" aria-label="Описание" />
    <button class="btn primary" :disabled="creating || !form.name.trim()">Создать</button>
    <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
  </form>

  <StateView
    :loading="loading"
    :error="error"
    :empty="!projects.length"
    :empty-text="showArchived ? 'Архив пуст' : 'Проектов пока нет — создайте первый или примите приглашение'"
    @retry="load"
  >
    <ul class="grid">
      <li v-for="p in projects" :key="p.id">
        <RouterLink :to="`/projects/${p.id}`" class="card project-card">
          <h2>{{ p.name }}</h2>
          <p class="muted">{{ p.description || 'Без описания' }}</p>
          <p class="meta">
            <span class="pill">{{ ROLE[p.role] }}</span>
            <span>{{ p.taskCount }} задач</span>
            <span>{{ p.memberCount }} участн.</span>
          </p>
        </RouterLink>
      </li>
    </ul>
  </StateView>
</template>
