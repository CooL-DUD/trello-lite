import { defineStore } from 'pinia';
import { api } from '../api.js';
import { socket } from '../socket.js';

export const useInvitesStore = defineStore('invites', {
  state: () => ({ items: [], loading: false, error: null, toast: '' }),
  getters: { count: (s) => s.items.length },
  actions: {
    async refresh() {
      this.loading = true;
      this.error = null;
      try {
        this.items = (await api('/invitations')).items;
      } catch (e) {
        this.error = e.message;
      } finally {
        this.loading = false;
      }
    },
    async accept(id) {
      const res = await api(`/invitations/${id}/accept`, { method: 'POST' });
      this.items = this.items.filter((i) => i.id !== id);
      return res;
    },
    async decline(id) {
      await api(`/invitations/${id}/decline`, { method: 'POST' });
      this.items = this.items.filter((i) => i.id !== id);
    },
  },
});

// Real-time notifications about invitations addressed to the current user.
socket.on('invitation:new', (p) => {
  const store = useInvitesStore();
  store.toast = `${p.from} приглашает вас в проект «${p.projectName}»`;
  store.refresh();
  setTimeout(() => (store.toast = ''), 6000);
});
socket.on('invitation:revoked', () => useInvitesStore().refresh());
