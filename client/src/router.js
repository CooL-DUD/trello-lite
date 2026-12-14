import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from './stores/auth.js';
import { setUnauthorizedHandler } from './api.js';

const routes = [
  { path: '/', redirect: '/projects' },
  { path: '/login', component: () => import('./views/LoginView.vue'), meta: { public: true, title: 'Вход' } },
  {
    path: '/register',
    component: () => import('./views/RegisterView.vue'),
    meta: { public: true, title: 'Регистрация' },
  },
  { path: '/projects', component: () => import('./views/ProjectsView.vue'), meta: { title: 'Проекты' } },
  { path: '/projects/:id', component: () => import('./views/BoardView.vue'), meta: { title: 'Доска' } },
  {
    path: '/projects/:id/settings',
    component: () => import('./views/ProjectSettingsView.vue'),
    meta: { title: 'Настройки проекта' },
  },
  { path: '/projects/:id/stats', component: () => import('./views/StatsView.vue'), meta: { title: 'Статистика' } },
  { path: '/my-tasks', component: () => import('./views/MyTasksView.vue'), meta: { title: 'Мои задачи' } },
  { path: '/invitations', component: () => import('./views/InvitationsView.vue'), meta: { title: 'Приглашения' } },
  { path: '/profile', component: () => import('./views/ProfileView.vue'), meta: { title: 'Профиль' } },
  {
    path: '/:pathMatch(.*)*',
    component: () => import('./views/NotFoundView.vue'),
    meta: { public: true, title: 'Не найдено' },
  },
];

export const router = createRouter({ history: createWebHistory(), routes });

// Route guard: protected pages require a session; login/register redirect away if logged in.
router.beforeEach(async (to) => {
  const auth = useAuthStore();
  await auth.ensureLoaded();
  if (!to.meta.public && !auth.user) return { path: '/login', query: { redirect: to.fullPath } };
  if ((to.path === '/login' || to.path === '/register') && auth.user) return '/projects';
});

router.afterEach((to) => {
  document.title = `${to.meta.title || ''} · Trello Lite`;
});

// Session expired while using the app -> back to login.
setUnauthorizedHandler(() => {
  const auth = useAuthStore();
  if (auth.user) {
    auth.setUser(null);
    router.push({ path: '/login', query: { redirect: router.currentRoute.value.fullPath } });
  }
});
