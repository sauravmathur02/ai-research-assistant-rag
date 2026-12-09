import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

// Produces README screenshots, GIF frames and the link-preview image. Run: npm run capture
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '../../../docs/screenshots');
const FRAMES = path.join(OUT, 'frames');
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(OUT, `${name}.png`) });

test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);

test.beforeAll(() => {
  fs.mkdirSync(FRAMES, { recursive: true });
  for (const f of fs.readdirSync(FRAMES)) fs.unlinkSync(path.join(FRAMES, f));
});

async function setTheme(page: Page, theme: 'dark' | 'light') {
  await page.addInitScript((t) => {
    localStorage.setItem('rag_theme', t);
    localStorage.setItem('ara_tour_done', '1');
  }, theme);
}

test('public pages', async ({ page }) => {
  await setTheme(page, 'dark');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.locator('.server-pill.ready')).toBeVisible();
  await page.waitForTimeout(7000); // let the hero animation reach the answer
  await shot(page, 'landing');

  await page.setViewportSize({ width: 1200, height: 630 });
  await page.screenshot({ path: path.resolve(__dirname, '../../public/og.png') });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/about');
  await expect(page.getByText('Design decisions')).toBeVisible();
  await shot(page, 'about');
  await page.screenshot({ path: path.join(OUT, 'about-full.png'), fullPage: true });

  await page.route('**/api/ready', (r) => r.fulfill({ status: 503, body: '' }));
  await page.goto('/');
  await page.evaluate(() => localStorage.removeItem('ara_tokens'));
  await page.reload();
  await page.getByRole('button', { name: /launch demo workspace|try the live demo/i }).click();
  await expect(page.getByText(/waking up the demo server/i)).toBeVisible();
  await page.waitForTimeout(2500);
  await shot(page, 'wake-up');
});

test('workspace pages and streaming GIF frames', async ({ page }) => {
  await setTheme(page, 'dark');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: /launch demo workspace|try the live demo/i }).click();
  await expect(page.getByText('What would you like to know?')).toBeVisible();
  await shot(page, 'chat-empty');

  // Record frames while an answer streams in.
  let frame = 0;
  let recording = true;
  const recorder = (async () => {
    while (recording && frame < 120) {
      await page.screenshot({ path: path.join(FRAMES, `${String(frame++).padStart(3, '0')}.png`) });
      await page.waitForTimeout(150);
    }
  })();
  await page.getByRole('button', { name: /compare pgvector and chromadb/i }).click();
  await expect(page.locator('.msg-meta').last()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(800);
  await page.locator('.cite-chip').first().click().catch(() => undefined);
  await page.waitForTimeout(1200);
  recording = false;
  await recorder;
  await shot(page, 'chat-answer');

  await page.goto('/#/app/knowledge');
  await expect(page.locator('.data-table').first()).toBeVisible();
  await shot(page, 'knowledge');

  await page.goto('/#/app/explore/search');
  await page.getByLabel('Search query').fill('HNSW recall');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.locator('.hit').first()).toBeVisible();
  await shot(page, 'explore-search');

  await page.goto('/#/app/explore/sql');
  await page.getByRole('tab', { name: 'SQL editor' }).click();
  await page.getByRole('button', { name: /run/i }).click();
  await expect(page.locator('.sql-table')).toBeVisible();
  await shot(page, 'explore-sql');

  await page.goto('/#/app/insights');
  await expect(page.locator('.kpi').first()).toBeVisible();
  await shot(page, 'insights');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/app/chat');
  await expect(page.locator('.a-block').first()).toBeVisible();
  await shot(page, 'mobile-chat');
  await page.getByRole('button', { name: 'Inspector' }).click();
  await page.waitForTimeout(400);
  await shot(page, 'mobile-inspector');
});

test('light theme', async ({ page }) => {
  await setTheme(page, 'light');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.waitForTimeout(7000);
  await shot(page, 'landing-light');
  await page.getByRole('button', { name: /launch demo workspace|try the live demo/i }).click();
  await expect(page.getByText('What would you like to know?')).toBeVisible();
  await page.getByRole('button', { name: /hybrid retrieval/i }).click();
  await expect(page.locator('.msg-meta').last()).toBeVisible({ timeout: 60_000 });
  await shot(page, 'chat-light');
});
