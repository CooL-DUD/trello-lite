<script setup>
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useInvitesStore } from '../stores/invites.js';
import StateView from '../components/StateView.vue';
import { formatDateTime } from '../utils.js';

const store = useInvitesStore();
const router = useRouter();
const message = ref('');
const ROLE = { member: 'участник', viewer: 'наблюдатель' };

async function accept(inv) {
  try {
    const { projectId } = await store.accept(inv.id);
    router.push(`/projects/${projectId}`);
  } catch (e) {
    message.value = e.message;
    store.refresh();
  }
}
async function decline(inv) {
  try {
    await store.decline(inv.id);
  } catch (e) {
    message.value = e.message;
    store.refresh();
  }
}

onMounted(() => store.refresh());
</script>

<template>
  <h1>Приглашения</h1>
  <p v-if="message" class="banner" role="alert">{{ message }}</p>
  <StateView
    :loading="store.loading && !store.items.length"
    :error="store.error"
    :empty="!store.items.length"
    empty-text="Новых приглашений нет"
    @retry="store.refresh"
  >
    <ul class="list">
      <li v-for="inv in store.items" :key="inv.id" class="card invite">
        <div>
          <strong>{{ inv.projectName }}</strong>
          <p class="muted small">
            От {{ inv.inviterName }} · роль: {{ ROLE[inv.role] }} · {{ formatDateTime(inv.createdAt) }}
          </p>
        </div>
        <div class="actions">
          <button class="btn primary" @click="accept(inv)">Принять</button>
          <button class="btn" @click="decline(inv)">Отклонить</button>
        </div>
      </li>
    </ul>
  </StateView>
</template>
