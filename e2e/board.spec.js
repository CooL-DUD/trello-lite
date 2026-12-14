import { test, expect } from '@playwright/test';
import { login, openDiplomaBoard, column } from './helpers.js';

test('owner creates a task, drags it to Done, and it stays there after reload', async ({ page }) => {
  const title = `E2E drag ${Date.now()}`;
  await login(page, 'alice@demo.kz');
  await openDiplomaBoard(page);

  const todo = column(page, 'To Do');
  const done = column(page, 'Done');
  await todo.getByLabel('Новая задача в колонке To Do').fill(title);
  await todo.getByLabel('Новая задача в колонке To Do').press('Enter');
  const card = todo.locator('.task-card', { hasText: title });
  await expect(card).toBeVisible();

  await card.dragTo(done.locator('.task-list'));
  await expect(done.locator('.task-card', { hasText: title })).toBeVisible();
  await expect(todo.locator('.task-card', { hasText: title })).toHaveCount(0);

  await page.reload();
  await expect(column(page, 'Done').locator('.task-card', { hasText: title })).toBeVisible();
  await expect(column(page, 'To Do').locator('.task-card', { hasText: title })).toHaveCount(0);
});

test('real-time: a task created by bob appears for alice without reload', async ({ browser }) => {
  const title = `E2E realtime ${Date.now()}`;
  const aliceCtx = await browser.newContext();
  const bobCtx = await browser.newContext();
  try {
    const alice = await aliceCtx.newPage();
    const bob = await bobCtx.newPage();
    await login(alice, 'alice@demo.kz');
    await openDiplomaBoard(alice);
    await login(bob, 'bob@demo.kz');
    await openDiplomaBoard(bob);

    // Both users are on the board (presence list), so alice is subscribed to updates.
    await expect(alice.locator('.online .avatar')).toHaveCount(2);

    const input = column(bob, 'To Do').getByLabel('Новая задача в колонке To Do');
    await input.fill(title);
    await input.press('Enter');
    await expect(column(bob, 'To Do').getByText(title)).toBeVisible();

    await expect(column(alice, 'To Do').getByText(title)).toBeVisible();
  } finally {
    await aliceCtx.close();
    await bobCtx.close();
  }
});

test('viewer cannot add tasks and cards are not draggable', async ({ page }) => {
  await login(page, 'carol@demo.kz');
  await openDiplomaBoard(page);
  await expect(page.getByText('Ваша роль: наблюдатель')).toBeVisible();

  const cards = page.locator('.task-card');
  await expect(cards.first()).toBeVisible();
  await expect(page.getByPlaceholder('+ Новая задача')).toHaveCount(0);
  await expect(page.getByPlaceholder('+ Добавить колонку')).toHaveCount(0);
  for (const card of await cards.all()) {
    await expect(card).toHaveAttribute('draggable', 'false');
  }
});
