<script setup>
import { reactive, ref } from 'vue';
import { useAuthStore } from '../stores/auth.js';

const auth = useAuthStore();
const name = ref(auth.user.name);
const pwd = reactive({ currentPassword: '', newPassword: '' });
const message = ref('');

async function run(payload, success) {
  message.value = '';
  try {
    await auth.updateProfile(payload);
    message.value = success;
    return true;
  } catch (e) {
    message.value = e.message;
    return false;
  }
}

const saveName = () => run({ name: name.value }, 'Имя обновлено');
async function changePassword() {
  if (await run({ ...pwd }, 'Пароль изменён')) Object.assign(pwd, { currentPassword: '', newPassword: '' });
}
</script>

<template>
  <h1>Профиль</h1>
  <p v-if="message" class="banner" role="status">{{ message }}</p>
  <section class="card">
    <h2>Данные</h2>
    <p class="muted">Email: {{ auth.user.email }}</p>
    <form class="inline-form" @submit.prevent="saveName">
      <input v-model="name" maxlength="80" aria-label="Имя" />
      <button class="btn primary" :disabled="!name.trim() || name === auth.user.name">Сохранить имя</button>
    </form>
  </section>
  <section class="card">
    <h2>Смена пароля</h2>
    <form class="stack narrow" @submit.prevent="changePassword">
      <label
        >Текущий пароль <input v-model="pwd.currentPassword" type="password" autocomplete="current-password"
      /></label>
      <label
        >Новый пароль (мин. 8 символов)
        <input v-model="pwd.newPassword" type="password" autocomplete="new-password" minlength="8"
      /></label>
      <button class="btn primary" :disabled="!pwd.currentPassword || pwd.newPassword.length < 8">
        Изменить пароль
      </button>
    </form>
  </section>
</template>
