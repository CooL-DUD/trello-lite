<script setup>
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth.js';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const email = ref('');
const password = ref('');
const error = ref('');
const busy = ref(false);

async function submit() {
  error.value = '';
  busy.value = true;
  try {
    await auth.login(email.value, password.value);
    router.push(route.query.redirect || '/projects');
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}

function demo(who) {
  email.value = `${who}@demo.kz`;
  password.value = 'password123';
}
</script>

<template>
  <section class="auth-card card">
    <h1>Вход</h1>
    <form novalidate @submit.prevent="submit">
      <label>Email <input v-model.trim="email" type="email" autocomplete="email" required /></label>
      <label>Пароль <input v-model="password" type="password" autocomplete="current-password" required /></label>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <button class="btn primary" :disabled="busy || !email || !password">{{ busy ? 'Входим…' : 'Войти' }}</button>
    </form>
    <p>Нет аккаунта? <RouterLink to="/register">Зарегистрироваться</RouterLink></p>
    <details class="demo">
      <summary>Демо-аккаунты (после <code>npm run seed</code>)</summary>
      <button class="btn small" @click="demo('alice')">Alice — owner</button>
      <button class="btn small" @click="demo('bob')">Bob — member</button>
      <button class="btn small" @click="demo('carol')">Carol — viewer</button>
      <button class="btn small" @click="demo('dave')">Dave — приглашён</button>
    </details>
  </section>
</template>
