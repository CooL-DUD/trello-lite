<script setup>
import { useRouter } from 'vue-router';
import { useAuthStore } from './stores/auth.js';
import { useInvitesStore } from './stores/invites.js';
import { connection } from './socket.js';

const auth = useAuthStore();
const invites = useInvitesStore();
const router = useRouter();

async function logout() {
  await auth.logout();
  router.push('/login');
}
</script>

<template>
  <header v-if="auth.user" class="topbar">
    <RouterLink to="/projects" class="brand">▦ Trello Lite</RouterLink>
    <nav class="nav" aria-label="Основная навигация">
      <RouterLink to="/projects">Проекты</RouterLink>
      <RouterLink to="/my-tasks">Мои задачи</RouterLink>
      <RouterLink to="/invitations">
        Приглашения
        <span v-if="invites.count" class="badge" :aria-label="`${invites.count} новых`">{{ invites.count }}</span>
      </RouterLink>
      <RouterLink to="/profile">{{ auth.user.name }}</RouterLink>
    </nav>
    <span
      class="conn"
      :class="connection.connected ? 'on' : 'off'"
      role="status"
      :title="connection.connected ? 'Онлайн-обновления работают' : 'Нет связи с сервером, переподключаемся…'"
    >
      {{ connection.connected ? '● онлайн' : '● нет связи' }}
    </span>
    <button class="btn ghost" @click="logout">Выйти</button>
  </header>

  <div v-if="invites.toast" class="toast" role="status">
    {{ invites.toast }} — <RouterLink to="/invitations">открыть</RouterLink>
  </div>

  <main class="main">
    <RouterView />
  </main>
</template>
