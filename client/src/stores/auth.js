import { defineStore } from 'pinia';
import { api } from '../api.js';
import { connectSocket, disconnectSocket } from '../socket.js';
import { useInvitesStore } from './invites.js';

export const useAuthStore = defineStore('auth', {
  state: () => ({ user: null, loaded: false }),
  actions: {
    async ensureLoaded() {
      if (this.loaded) return;
      try {
        const { user } = await api('/auth/me');
        this.setUser(user);
      } catch {
        this.user = null;
      }
      this.loaded = true;
    },
    setUser(user) {
      this.user = user;
      this.loaded = true;
      if (user) {
        connectSocket();
        useInvitesStore().refresh();
      } else {
        disconnectSocket();
      }
    },
    async login(email, password) {
      const { user } = await api('/auth/login', { method: 'POST', body: { email, password } });
      this.setUser(user);
    },
    async register(payload) {
      const { user } = await api('/auth/register', { method: 'POST', body: payload });
      this.setUser(user);
    },
    async logout() {
      await api('/auth/logout', { method: 'POST' }).catch(() => {});
      this.setUser(null);
    },
    async updateProfile(payload) {
      const { user } = await api('/auth/me', { method: 'PATCH', body: payload });
      this.user = user;
    },
  },
});
