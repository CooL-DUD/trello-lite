import js from '@eslint/js';
import pluginVue from 'eslint-plugin-vue';
import globals from 'globals';
import prettier from 'eslint-config-prettier';

export default [
  {
    ignores: ['**/node_modules/**', '**/dist/**', 'server/data/**', 'playwright-report/**', 'test-results/**'],
  },
  js.configs.recommended,
  {
    files: ['server/**/*.js', 'e2e/**/*.js', '*.config.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node } },
  },
  ...pluginVue.configs['flat/recommended'].map((c) => ({ ...c, files: ['client/**/*.{js,vue}'] })),
  {
    files: ['client/**/*.{js,vue}'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.browser } },
  },
  {
    files: ['client/vite.config.js', 'client/vitest.config.js'],
    languageOptions: { globals: { ...globals.node } },
  },
  prettier,
];
