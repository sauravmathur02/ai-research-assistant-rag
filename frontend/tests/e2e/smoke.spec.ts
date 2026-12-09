import { expect, test } from '@playwright/test';

// The recruiter path, end to end: landing -> guest demo -> ask -> inspect -> knowledge -> explore.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ara_tour_done', '1'));
});

test('guest can ask a question and inspect the answer', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Ask questions across your documents');
  await page.getByRole('button', { name: /launch demo workspace|try the live demo/i }).click();

  await expect(page).toHaveURL(/#\/app\/chat/);
  await expect(page.getByText('What would you like to know?')).toBeVisible();

  await page.getByRole('button', { name: /hybrid retrieval/i }).click();
  const answer = page.locator('.a-block .md-body').last();
  await expect(answer).not.toBeEmpty();
  await expect(page.locator('.msg-meta').last()).toContainText('sources');

  const inspector = page.getByLabel('Answer inspector');
  await expect(inspector.getByRole('heading', { name: 'Pipeline' })).toBeVisible();
  await expect(inspector.locator('.tl-row').first()).toContainText('Planner');
  await expect(inspector.locator('.insp-src').first()).toBeVisible();

  await page.getByRole('link', { name: 'Knowledge' }).first().click();
  await expect(page.locator('.data-table').first().locator('tbody tr')).toHaveCount(3);

  await page.getByRole('link', { name: 'Explore' }).first().click();
  await page.getByLabel('Search query').fill('pgvector cosine');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.locator('.hit').first()).toContainText('vector_databases.txt');
});
