// Suite-Build-1 (24 Dec 2026): the header is one sheet with the page, and phones switch theme with a
// crescent moon. Real built app, real CSP. What it can't see: rings in the grain, or how Safari and a
// phone draw it (Playwright WebKit is not Safari). That stays a look by eye (Suite-Design-v1 §8).
import { test, expect } from '@playwright/test';

const RECEIVER = '/?uuid=00000000-0000-4000-8000-000000000000#nothing';   // receiver mode, closed link
const theme = (page) => page.evaluate(() => document.documentElement.dataset.theme);
const grainLoaded = (page) => page.evaluate(async () => {
  const url = getComputedStyle(document.body, '::before').backgroundImage.match(/url\("(.*)"\)/)[1];
  const i = new Image(); i.src = url; await i.decode();
});

// Mean brightness (0 to 255) of each strip of the page, read from a screenshot in a blank page.
async function brightness(page, clips) {
  const reader = await page.context().newPage();
  const out = [];
  for (const clip of clips) {
    const png = (await page.screenshot({ clip, animations: 'disabled' })).toString('base64');
    out.push(await reader.evaluate(async (b64) => {
      const i = new Image(); i.src = 'data:image/png;base64,' + b64; await i.decode();
      const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
      const x = c.getContext('2d'); x.drawImage(i, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      let sum = 0; for (let p = 0; p < d.length; p += 4) sum += (d[p] + d[p + 1] + d[p + 2]) / 3;
      return sum / (d.length / 4);
    }, png));
  }
  await reader.close();
  return out;
}

// The empty part of the header (between the name and the links), and the same width of page under the line.
async function strips(page) {
  const gap = await page.evaluate(() => {
    const a = document.querySelector('.wordmark').getBoundingClientRect().right;
    const b = document.querySelector('.site-nav').getBoundingClientRect().left;
    return { x: Math.ceil(a) + 8, width: Math.floor(b - a) - 16 };
  });
  expect(gap.width).toBeGreaterThan(100);
  return [{ ...gap, y: 28, height: 26 }, { ...gap, y: 59, height: 26 }];
}

for (const scale of [1, 2, 3]) {
  test(`Carbon: the header is as bright as the page under it, at ${scale}x`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: scale });
    const page = await context.newPage();
    await page.goto('/verify/');
    await grainLoaded(page);
    const [head, below] = await brightness(page, await strips(page));
    console.log(`header ${head.toFixed(2)}, page ${below.toFixed(2)}`);
    expect(head).toBeGreaterThan(25);   // the flat ground alone is 24.7: grain is there
    expect(Math.abs(head - below)).toBeLessThan(1);
    await context.close();
  });
}

test('scrolled: nothing shows through the header, and the page gets no longer', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/verify/');
  await grainLoaded(page);
  const [clip] = await strips(page);
  const [before] = await brightness(page, [clip]);
  const height = () => page.evaluate(() => document.documentElement.scrollHeight);
  const tall = await height();
  await page.evaluate(() => scrollTo(0, 400));
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(400);
  const [after] = await brightness(page, [clip]);
  expect(Math.abs(after - before)).toBeLessThan(0.2);
  await page.evaluate(() => scrollTo(0, 1e6));
  expect(await height()).toBe(tall);
});

test('one value sets the glow for the page and the header', async ({ page }) => {
  await page.goto('/');
  const glow = () => page.evaluate(() => [
    getComputedStyle(document.documentElement, '::before').opacity,
    getComputedStyle(document.getElementById('site-header'), '::after').opacity,
  ]);
  expect(await glow()).toEqual(['0.85', '0.85']);
  await page.evaluate(() => document.documentElement.style.setProperty('--glow', '.4'));
  expect(await glow()).toEqual(['0.4', '0.4']);
});

test('Paper is flat: no grain on the page or the header', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('rs-theme', 'paper'));
  await page.goto('/');
  expect(await page.evaluate(() => {
    const h = document.getElementById('site-header');
    return [[document.body, '::before'], [document.documentElement, '::before'], [h, '::before'], [h, '::after']]
      .map(([e, p]) => getComputedStyle(e, p).backgroundImage);
  })).toEqual(['none', 'none', 'none', 'none']);
});

test('the moon switches the theme, keeps it after a reload, and says what it will do', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/');
  const moon = page.locator('#app-moon');
  await expect(moon).toHaveAccessibleName('Switch to Paper');
  await moon.click();
  expect(await theme(page)).toBe('paper');
  await expect(moon).toHaveAccessibleName('Switch to Carbon');
  await page.reload();
  expect(await theme(page)).toBe('paper');
  await expect(moon).toHaveAccessibleName('Switch to Carbon');
  await moon.click();
  expect(await theme(page)).toBe('carbon');
  await expect(moon).toHaveAccessibleName('Switch to Paper');
});

test('the words from 641 px, the moon to 640 px, and they agree', async ({ page }) => {
  await page.setViewportSize({ width: 641, height: 800 });
  await page.goto('/');
  const words = page.locator('#app-theme');
  const moon = page.locator('#app-moon');
  await expect(words).toBeVisible();
  await expect(moon).toBeHidden();
  await words.click();
  await expect(words).toHaveText('Paper / Carbon');
  await page.setViewportSize({ width: 640, height: 800 });
  await expect(words).toBeHidden();
  await expect(moon).toBeVisible();
  await expect(moon).toHaveAccessibleName('Switch to Carbon');
});

for (const width of [320, 360, 375]) {
  for (const [name, url] of [['upload', '/'], ['receiver', RECEIVER], ['sign-in', '/signin/']]) {
    test(`${width} px, ${name}: the header fits and the moon is easy to press`, async ({ page }) => {
      await page.setViewportSize({ width, height: 667 });
      await page.goto(url);
      if (name === 'upload') await expect(page.locator(width > 360 ? '#app-account' : '#nav-hamburger')).toBeVisible();
      if (name === 'receiver') await expect(page.locator('#nav-hamburger')).toBeHidden();
      const r = await page.evaluate(() => {
        const shown = [...document.querySelectorAll('.wordmark, .site-nav > *')].filter((e) => e.getClientRects().length);
        const boxes = shown.map((e) => { const b = e.getBoundingClientRect(); return { id: e.id || e.className, l: b.left, r: b.right, w: b.width, h: b.height }; });
        return { boxes, wide: document.documentElement.scrollWidth };
      });
      expect(r.wide).toBeLessThanOrEqual(width);
      for (let i = 1; i < r.boxes.length; i++) expect(r.boxes[i].l, `${r.boxes[i].id} runs into ${r.boxes[i - 1].id}`).toBeGreaterThanOrEqual(r.boxes[i - 1].r);
      expect(r.boxes.at(-1).r).toBeLessThanOrEqual(width);
      const moon = r.boxes.find((b) => b.id === 'app-moon');
      expect([moon.w, moon.h]).toEqual([40, 44]);
      expect(r.boxes.at(-1).id).toBe(name === 'receiver' ? 'app-moon' : 'nav-hamburger');
    });
  }
}

test('menu: Labs after Notes, no Legend, no second theme switch', async ({ page }) => {
  await page.goto('/');
  for (const menu of ['.site-nav', '#nav-drawer']) {
    const links = await page.locator(`${menu} > a:not(.app-account)`).evaluateAll((as) => as.map((a) => [a.textContent, a.href]));
    expect(links.map(([t]) => t)).toEqual(['Share', 'Notes', 'Labs', 'Editorial', 'Support', 'Privacy']);
    expect(links[2][1]).toBe('https://refueler.io/labs/');
  }
  await expect(page.locator('#nav-drawer button')).toHaveCount(0);
});
