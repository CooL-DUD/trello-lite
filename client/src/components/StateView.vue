<script setup>
// Shared loading / error / empty states, used on every page.
defineProps({
  loading: Boolean,
  error: { type: String, default: '' },
  empty: Boolean,
  emptyText: { type: String, default: 'Здесь пока пусто' },
});
defineEmits(['retry']);
</script>

<template>
  <div v-if="loading" class="state" role="status" aria-live="polite">
    <span class="spinner" aria-hidden="true"></span> Загрузка…
  </div>
  <div v-else-if="error" class="state error" role="alert">
    {{ error }}
    <button class="btn small" @click="$emit('retry')">Повторить</button>
  </div>
  <div v-else-if="empty" class="state empty">{{ emptyText }}</div>
  <slot v-else />
</template>
