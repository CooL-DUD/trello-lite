<script setup>
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '../api.js';
import StateView from '../components/StateView.vue';

const projectId = Number(useRoute().params.id);
const stats = ref(null);
const loading = ref(true);
const error = ref('');
const PRIORITY = { low: 'низкий', medium: 'средний', high: 'высокий' };

async function load() {
  loading.value = true;
  try {
    stats.value = await api(`/projects/${projectId}/stats`);
    error.value = '';
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}

const pct = (n) => (stats.value.totals.total ? Math.round((n / stats.value.totals.total) * 100) : 0);
onMounted(load);
</script>

<template>
  <div class="page-head">
    <h1>Статистика проекта</h1>
    <RouterLink class="btn" :to="`/projects/${projectId}`">← К доске</RouterLink>
  </div>
  <StateView
    :loading="loading"
    :error="error"
    :empty="stats && !stats.totals.total"
    empty-text="В проекте ещё нет задач"
    @retry="load"
  >
    <template v-if="stats">
      <div class="kpis">
        <div class="card kpi">
          <span>{{ stats.totals.total }}</span>всего задач
        </div>
        <div class="card kpi">
          <span>{{ stats.totals.done }}</span>выполнено ({{ pct(stats.totals.done) }}%)
        </div>
        <div class="card kpi warn">
          <span>{{ stats.totals.overdue }}</span>просрочено
        </div>
        <div class="card kpi">
          <span>{{ stats.totals.completedThisWeek }}</span>закрыто за 7 дней
        </div>
      </div>

      <section class="card">
        <h2>По колонкам</h2>
        <div v-for="c in stats.byColumn" :key="c.id" class="bar-row">
          <span class="bar-label">{{ c.name }}</span>
          <span class="bar"><span :style="{ width: pct(c.count) + '%' }"></span></span>
          <span class="bar-value">{{ c.count }}</span>
        </div>
      </section>

      <section class="card">
        <h2>По исполнителям</h2>
        <div v-for="a in stats.byAssignee" :key="a.name" class="bar-row">
          <span class="bar-label">{{ a.name }}</span>
          <span class="bar"><span :style="{ width: pct(a.count) + '%' }"></span></span>
          <span class="bar-value">{{ a.done }}/{{ a.count }}</span>
        </div>
      </section>

      <section class="card">
        <h2>По приоритету</h2>
        <div v-for="p in stats.byPriority" :key="p.priority" class="bar-row">
          <span class="bar-label">{{ PRIORITY[p.priority] }}</span>
          <span class="bar"><span :class="p.priority" :style="{ width: pct(p.count) + '%' }"></span></span>
          <span class="bar-value">{{ p.count }}</span>
        </div>
      </section>
    </template>
  </StateView>
</template>
