import { expect } from '@playwright/test';

export const PASSWORD = 'password123';

/** Logs in through the UI and waits for the projects page. */
export async function login(page, email) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Пароль').fill(PASSWORD);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page).toHaveURL(/\/projects$/);
}

/** Opens the "Diploma Website" board from the projects list. */
export async function openDiplomaBoard(page) {
  await page.getByRole('link', { name: /Diploma Website/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: /Diploma Website/ })).toBeVisible();
}

export const column = (page, name) => page.getByRole('region', { name: `Колонка ${name}` });
