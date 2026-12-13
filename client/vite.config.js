import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// In development the Vue app runs on :5173 and proxies API + WebSocket to the
// Node server on :3000, so the browser sees a single origin (cookies just work).
export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/socket.io': { target: 'http://localhost:3000', ws: true },
    },
  },
});
