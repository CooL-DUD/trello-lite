import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.js'],
    // Fixed timezone so formatDateTime results are deterministic on any machine / CI.
    env: { TZ: 'Asia/Almaty' },
  },
});
