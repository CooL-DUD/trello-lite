<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api.js';
import { useAuthStore } from '../stores/auth.js';
import StateView from '../components/StateView.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const projectId = Number(route.params.id);

const project = ref(null);
const members = ref([]);
const invitations = ref([]);
const loading = ref(true);
const error = ref('');
const message = ref('');
const form = reactive({ name: '', description: '' });
const invite = reactive({ email: '', role: 'member' });

const isOwner = computed(() => project.value?.role === 'owner');
const ROLE = { owner: 'владелец', member: 'участник', viewer: 'наблюдатель' };

async function load() {
  loading.value = true;
  try {
    const data = await api(`/projects/${projectId}`);
    project.value = data.project;
    members.value = data.members;
    Object.assign(form, { name: data.project.name, description: data.project.description });
    if (data.project.role === 'owner') invitations.value = (await api(`/projects/${projectId}/invitations`)).items;
    error.value = '';
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}

async function run(fn, success) {
  message.value = '';
  try {
    await fn();
    if (success) message.value = success;
  } catch (e) {
    message.value = e.message;
  }
}

const saveProject = () =>
  run(async () => {
    const { project: p } = await api(`/projects/${projectId}`, { method: 'PATCH', body: { ...form } });
    project.value = p;
  }, 'Сохранено');

const toggleArchive = () =>
  run(
    async () => {
      const { project: p } = await api(`/projects/${projectId}`, {
        method: 'PATCH',
        body: { archived: !project.value.archived },
      });
      project.value = p;
    },
    project.value.archived ? 'Проект восстановлен из архива' : 'Проект перенесён в архив',
  );

const deleteProject = () => {
  if (!confirm(`Удалить проект «${project.value.name}» со всеми задачами? Это нельзя отменить.`)) return;
  run(async () => {
    await api(`/projects/${projectId}`, { method: 'DELETE' });
    router.push('/projects');
  });
};

const sendInvite = () =>
  run(async () => {
    const { invitation } = await api(`/projects/${projectId}/invitations`, { method: 'POST', body: { ...invite } });
    invitations.value.unshift(invitation);
    invite.email = '';
  }, 'Приглашение отправлено — пользователь увидит его в разделе «Приглашения»');

const revoke = (inv) =>
  run(async () => {
    await api(`/invitations/${inv.id}`, { method: 'DELETE' });
    invitations.value = invitations.value.filter((i) => i.id !== inv.id);
  }, 'Приглашение отозвано');

const changeRole = (m, role) =>
  run(async () => {
    members.value = (await api(`/projects/${projectId}/members/${m.id}`, { method: 'PATCH', body: { role } })).items;
  }, 'Роль изменена');

const removeMember = (m) => {
  const self = m.id === auth.user.id;
  if (!confirm(self ? 'Покинуть проект?' : `Исключить ${m.name} из проекта?`)) return;
  run(async () => {
    await api(`/projects/${projectId}/members/${m.id}`, { method: 'DELETE' });
    if (self) return router.push('/projects');
    members.value = members.value.filter((x) => x.id !== m.id);
  });
};

onMounted(load);
</script>

<template>
  <StateView :loading="loading" :error="error" @retry="load">
    <template v-if="project">
      <div class="page-head">
        <h1>{{ isOwner ? 'Настройки проекта' : 'Участники проекта' }}</h1>
        <RouterLink class="btn" :to="`/projects/${projectId}`">← К доске</RouterLink>
      </div>
      <p v-if="message" class="banner" role="status">{{ message }}</p>

      <section v-if="isOwner" class="card">
        <h2>Проект</h2>
        <form class="stack" @submit.prevent="saveProject">
          <label>Название <input v-model="form.name" maxlength="100" required /></label>
          <label>Описание <textarea v-model="form.description" rows="2" maxlength="1000"></textarea></label>
          <div class="actions">
            <button class="btn primary" :disabled="!form.name.trim()">Сохранить</button>
            <button type="button" class="btn" @click="toggleArchive">
              {{ project.archived ? 'Вернуть из архива' : 'В архив' }}
            </button>
            <button type="button" class="btn danger" @click="deleteProject">Удалить проект</button>
          </div>
        </form>
      </section>

      <section class="card">
        <h2>Участники ({{ members.length }})</h2>
        <table class="table">
          <thead>
            <tr>
              <th>Имя</th>
              <th>Email</th>
              <th>Роль</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="m in members" :key="m.id">
              <td>{{ m.name }}<span v-if="m.id === auth.user.id" class="muted"> (вы)</span></td>
              <td>{{ m.email }}</td>
              <td>
                <select
                  v-if="isOwner && m.role !== 'owner'"
                  :value="m.role"
                  :aria-label="`Роль ${m.name}`"
                  @change="changeRole(m, $event.target.value)"
                >
                  <option value="member">участник</option>
                  <option value="viewer">наблюдатель</option>
                </select>
                <span v-else>{{ ROLE[m.role] }}</span>
              </td>
              <td>
                <button v-if="isOwner && m.role !== 'owner'" class="link danger" @click="removeMember(m)">
                  исключить
                </button>
                <button v-else-if="!isOwner && m.id === auth.user.id" class="link danger" @click="removeMember(m)">
                  покинуть проект
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <section v-if="isOwner" class="card">
        <h2>Пригласить участника</h2>
        <p class="muted small">
          Пользователь должен быть уже зарегистрирован. Он увидит приглашение у себя и сможет принять или отклонить его.
        </p>
        <form class="inline-form" @submit.prevent="sendInvite">
          <input
            v-model.trim="invite.email"
            type="email"
            placeholder="email пользователя"
            required
            aria-label="Email"
          />
          <select v-model="invite.role" aria-label="Роль">
            <option value="member">участник</option>
            <option value="viewer">наблюдатель</option>
          </select>
          <button class="btn primary" :disabled="!invite.email || project.archived">Пригласить</button>
        </form>
        <h3>Ожидают ответа</h3>
        <p v-if="!invitations.length" class="muted">Нет активных приглашений</p>
        <ul v-else class="list">
          <li v-for="inv in invitations" :key="inv.id">
            {{ inv.inviteeName }} ({{ inv.inviteeEmail }}) — {{ ROLE[inv.role] }}
            <button class="link danger" @click="revoke(inv)">отозвать</button>
          </li>
        </ul>
      </section>
    </template>
  </StateView>
</template>
