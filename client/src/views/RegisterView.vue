<script setup>
import { computed, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth.js';

const auth = useAuthStore();
const router = useRouter();
const form = reactive({ name: '', email: '', password: '' });
const error = ref('');
const busy = ref(false);

// Client-side validation mirrors the server rules (the server still re-checks everything).
const problems = computed(() => {
  const p = [];
  if (!form.name.trim()) p.push('Укажите имя');
  if (!/^\S+@\S+\.\S+$/.test(form.email)) p.push('Некорректный email');
  if (form.password.length < 8) p.push('Пароль — минимум 8 символов');
  return p;
});

async function submit() {
  if (problems.value.length) return;
  error.value = '';
  busy.value = true;
  try {
    await auth.register({ ...form });
    router.push('/projects');
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="auth-card card">
    <h1>Регистрация</h1>
    <form novalidate @submit.prevent="submit">
      <label>Имя <input v-model="form.name" autocomplete="name" maxlength="80" required /></label>
      <label>Email <input v-model.trim="form.email" type="email" autocomplete="email" required /></label>
      <label
        >Пароль <input v-model="form.password" type="password" autocomplete="new-password" minlength="8" required
      /></label>
      <ul v-if="problems.length && (form.name || form.email || form.password)" class="hint">
        <li v-for="p in problems" :key="p">{{ p }}</li>
      </ul>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <button class="btn primary" :disabled="busy || problems.length > 0">
        {{ busy ? 'Создаём…' : 'Создать аккаунт' }}
      </button>
    </form>
    <p>Уже есть аккаунт? <RouterLink to="/login">Войти</RouterLink></p>
  </section>
</template>
