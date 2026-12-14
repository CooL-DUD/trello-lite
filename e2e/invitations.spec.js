import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test('invited user accepts the invitation and lands on the project board', async ({ page }) => {
  await login(page, 'dave@demo.kz');
  await expect(page.getByText('Проектов пока нет')).toBeVisible();

  await page
    .getByRole('navigation', { name: 'Основная навигация' })
    .getByRole('link', { name: /Приглашения/ })
    .click();
  const invite = page.locator('.invite', { hasText: 'Diploma Website' });
  await expect(invite).toBeVisible();
  await invite.getByRole('button', { name: 'Принять' }).click();

  await expect(page).toHaveURL(/\/projects\/\d+$/);
  await expect(page.getByRole('heading', { level: 1, name: /Diploma Website/ })).toBeVisible();
  await expect(page.getByText('Ваша роль: участник')).toBeVisible();
});
