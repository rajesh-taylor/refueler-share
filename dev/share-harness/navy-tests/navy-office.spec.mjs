// navy-office.spec.mjs — Navy Office in a real browser, made-up figures (Navy-Office-Design-1 · 22 Dec 2026).
//   npx playwright test -c playwright.navy.config.mjs --project=chromium
import { test, expect } from '@playwright/test';

const FAKE = `http://localhost:${+process.env.NAVY_TEST_PORT || 8786}`;
const ADMIN = 'fake-admin-key', HELPER = 'fake-helper-key';
const PAGES = ['overview', 'growth', 'growth/use', 'transfers', 'health', 'storage', 'cases', 'status', 'sandbox'];
const tell = async (path) => (await fetch(FAKE + path)).json();
const post = (path, body) => fetch(FAKE + path, { method: 'POST', headers: { 'X-Admin-Key': ADMIN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());

let faults;
test.beforeEach(async ({ page }) => {
  for (const p of ['/_navy', '/_register', '/_status']) await tell(p);
  faults = [];
  page.on('pageerror', (e) => faults.push(e.message));
  page.on('console', (m) => { if (/Content.Security.Policy|Trusted ?Types?|violat/i.test(m.text())) faults.push(m.text()); });
});
test.afterEach(() => expect(faults).toEqual([]));

/** Already signed in, on one page, with every card answered. */
async function on(page, where, { theme = 'carbon', key = ADMIN } = {}) {
  await page.addInitScript(([t, k]) => { if (!localStorage.getItem('rs-theme')) localStorage.setItem('rs-theme', t); if (!sessionStorage.getItem('seen')) { sessionStorage.setItem('dash_key', k); sessionStorage.setItem('seen', '1'); } }, [theme, key]);
  await page.goto(`/#${where}`);
  await expect(page.locator('#shell')).toBeVisible();
  await settled(page);
}
const settled = (page) => expect(page.locator('[aria-busy]')).toHaveCount(0);

test('signing in: a wrong key is refused, the right one opens Overview, Sign out forgets it', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#gate')).toBeVisible();
  await expect(page.locator('#shell')).toBeHidden();
  await page.fill('#key', 'nonsense');
  await page.press('#key', 'Enter');
  await expect(page.locator('#gate-msg')).toHaveText('Key ceremony has failed.');
  await page.fill('#key', ADMIN);
  await page.click('#go');
  await expect(page.locator('h1:visible')).toHaveText('Overview');
  await expect(page).toHaveTitle('Overview · Navy Office');
  await settled(page);
  await page.reload();
  await expect(page.locator('h1:visible')).toHaveText('Overview');       // kept for this tab
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.locator('#gate')).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('dash_key'))).toBeNull();
});

test('the sign-in picture: asked for only while signing in, and the page works without it', async ({ page }) => {
  const asked = [];
  await page.route('**/img/sign-in.webp', (r) => { asked.push(1); return r.fulfill({ status: 404, body: '' }); });
  await page.goto('/');
  await expect(page.getByLabel('Key', { exact: true })).toBeFocused();                    // the label is there for screen readers
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  for (const [w, h] of [[1440, 900], [375, 812], [667, 375]]) {
    await page.setViewportSize({ width: w, height: h });
    await expect(page.locator('#go')).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  }
  await page.fill('#key', ADMIN);
  await page.press('#key', 'Enter');
  await expect(page.locator('#shell')).toBeVisible();
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundImage)).toBe('none');
});

for (const theme of ['paper', 'carbon']) {
  for (const [size, width, height] of [['desktop', 1440, 900], ['phone', 375, 812]]) {
    test(`every page, ${theme}, ${size}: nothing off the side, nothing under 12 px, contrast at least 4.5`, async ({ page }) => {
      await tell('/_seed?tier=free&n=11&age=0'); await tell('/_seed?tier=api&age=1&done=0');
      await post('/admin/reports/open', { training: true, route: 'report@', category: 'fraud', uuid8: '0f8fad5b' });
      await page.setViewportSize({ width, height });
      await on(page, 'overview', { theme });
      for (const p of PAGES) {
        await page.evaluate((h) => { location.hash = h; }, p);
        await settled(page);
        await expect(page.locator('h1:visible')).toHaveCount(1);
        const bad = await page.evaluate(() => {
          const out = [], W = document.documentElement.clientWidth;
          const rgb = (c) => { const m = c.match(/[\d.]+/g).map(Number); return m.length > 3 ? m : [...m, 1]; };
          const lum = ([r, g, b]) => { const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
          const ground = (e) => { const stack = []; for (let x = e; x; x = x.parentElement) { const c = rgb(getComputedStyle(x).backgroundColor); if (c[3]) stack.push(c); if (c[3] === 1) break; } return stack.reverse().reduce((a, c) => a.map((v, i) => v * (1 - c[3]) + c[i] * c[3]), [255, 255, 255]); };
          if (document.documentElement.scrollWidth > W) out.push(`page is ${document.documentElement.scrollWidth} wide in ${W}`);
          for (const e of document.querySelectorAll('body *')) {
            if (!e.checkVisibility() || ![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) continue;
            const s = getComputedStyle(e), what = e.textContent.trim().slice(0, 40);
            if (parseFloat(s.fontSize) < 12) out.push(`${s.fontSize}: ${what}`);
            if (e.matches(':disabled')) continue;
            const a = lum(rgb(e instanceof SVGElement ? s.fill : s.color)), b = lum(ground(e)), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
            if (ratio < 4.5) out.push(`contrast ${ratio.toFixed(2)}: ${what}`);
          }
          return out;
        });
        expect(bad, p).toEqual([]);
      }
    });
  }
}

test('the first cards agree with the figures behind them', async ({ page }) => {
  await on(page, 'overview');
  const g = await (await fetch(`${FAKE}/admin/growth?range=30d`, { headers: { 'X-Admin-Key': ADMIN } })).json();
  const passes = g.rows.reduce((n, r) => n + r.p[0] + r.p[1] + r.p[2], 0);
  await expect(page.locator('.card', { hasText: 'Upload passes, 30 days' }).locator('.v')).toHaveText(passes.toLocaleString('en-GB'));
  await expect(page.locator('.card', { hasText: 'Monthly income' }).locator('.v')).toHaveText('£336');
});

test('an open case is on Overview and beside Cases', async ({ page }) => {
  await post('/admin/reports/open', { training: true, route: 'report@', category: 'fraud', uuid8: '0f8fad5b' });
  await on(page, 'overview');
  await expect(page.locator('.need')).toContainText('One case needs you: T-2026-001');
  await expect(page.locator('.nav .count')).toHaveText('1');
  await page.locator('.need a').click();
  await expect(page.locator('#cases')).toBeVisible();
});

test('the menu, the keyboard and the theme', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await on(page, 'overview', { theme: 'paper' });
  await page.locator('summary', { hasText: 'Menu' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('link', { name: 'Storage' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('h1:visible')).toHaveText('Storage');
  await expect(page.locator('.menu')).not.toHaveAttribute('open');          // it closes itself
  expect(await page.evaluate(() => document.activeElement.id)).toBe('page');
  await page.locator('summary', { hasText: 'Menu' }).click();
  await page.getByRole('button', { name: 'Change to Carbon' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'carbon');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'carbon');
});

test('old addresses still land', async ({ page }) => {
  await on(page, 'metrics');
  for (const [old, title] of [['metrics', 'Health'], ['data', 'Transfers'], ['reports', 'Cases'], ['ops', 'Status'], ['api', 'Sandbox'], ['speed', 'Overview'], ['constructor', 'Overview']]) {
    await page.evaluate((h) => { location.hash = h; }, old);
    await expect(page.locator('h1:visible')).toHaveText(title);
  }
  await settled(page);
});

test('a helper’s key sees Cases and nothing else', async ({ page }) => {
  const asked = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/admin/')) asked.push(u.pathname); });
  await on(page, 'growth', { key: HELPER });
  await expect(page.locator('h1:visible')).toHaveText('Cases');
  await expect(page.locator('.nav a')).toHaveText(['Cases']);
  await expect(page.locator('#view')).toBeHidden();
  await page.evaluate(() => { location.hash = 'storage'; });
  await expect(page.locator('h1:visible')).toHaveText('Cases');
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeHidden();
  expect(asked.filter((p) => !p.startsWith('/admin/reports/'))).toEqual([]);
});

test('one failed request spoils one card; a missing route reads as no figures yet', async ({ page }) => {
  await tell('/_navy?fail=/admin/metrics&missing=/admin/health');
  await on(page, 'overview');
  await expect(page.locator('.card', { hasText: 'Live transfers' }).locator('.v')).toHaveText('26');
  const income = page.locator('.card', { hasText: 'Monthly income' });      // named, though its figures didn't come
  await expect(income).toContainText('No answer just now.');
  await expect(income.locator('.v')).toHaveCount(0);
  await page.evaluate(() => { location.hash = 'health'; });
  await settled(page);
  await expect(page.locator('#view')).toContainText('No figures yet');
});

test('the plain name leads; its London name sits underneath', async ({ page }) => {
  await on(page, 'transfers');
  await expect(page.locator('h1:visible')).toHaveText('Transfers');
  await expect(page.locator('.london')).toHaveText('Execution Dock');
  await expect(page.locator('.nav')).not.toContainText('Execution Dock');
  await expect(page.locator('.brand')).toHaveText('Refueler / Navy Office');
  await page.evaluate(() => { location.hash = 'storage'; }); await settled(page);
  await expect(page.locator('.fig', { hasText: 'Waiting for the sweep' })).toContainText('Three Tides: kept 48 hours, then cleared at 03:33 GMT');
  await expect(page.locator('.london')).toHaveCount(0);
  await page.evaluate(() => { location.hash = 'health'; }); await settled(page);
  await expect(page.locator('h1:visible')).toHaveText('Health');
  await expect(page.locator('.london')).toHaveText(/^The Dragon holds: [\d.]+% of requests failed in the last day, and no notice is showing\.$/);
});

test('the Dragon: every state has its reason, and it never holds on a missing figure', async ({ page }) => {
  await on(page, 'health');
  const say = (...a) => page.evaluate(async (a) => (await import('/pages.js')).dragon(...a), a);
  const ok = { state: 'operational' }, q = (failed, total) => ({ requests: { failed, total } });
  expect(await say(ok, q(1, 1000), 1000)).toBe('The Dragon holds: 0.1% of requests failed in the last day, and no notice is showing.');
  expect(await say(ok, q(4, 40), 1000)).toContain('The Dragon holds');            // four failures are too few to judge by
  expect(await say(ok, q(20, 1000), 1000)).toBe('The Dragon sleeps: 2.0% of requests failed in the last day.');
  expect(await say(ok, q(200, 1000), 1000)).toBe('The Dragon has fallen: 20.0% of requests failed in the last day.');
  expect(await say({ state: 'degraded' }, q(0, 10), 1000)).toBe('The Dragon sleeps: a fault notice is showing.');
  expect(await say({ state: 'maintenance' }, q(0, 10), 1000)).toBe('The Dragon has fallen: a maintenance notice is showing.');
  expect(await say({ state: 'maintenance', maintenance: { scheduled_at: 2000 } }, q(0, 10), 1000)).toContain('holds: 0.0% of requests failed in the last day, and work is planned for later');
  for (const [s, x] of [[null, q(0, 10)], [ok, null], [ok, { requests: null }]]) expect(await say(s, x, 1000)).toBe('The Dragon: no answer just now.');
  expect(await say(ok, q(0, 0), 1000)).toContain('nothing to go on');
});

test('nothing yet: noughts, not errors', async ({ page }) => {
  await tell('/_navy?quiet=1');
  await on(page, 'overview');
  for (const p of PAGES) { await page.evaluate((h) => { location.hash = h; }, p); await settled(page); await expect(page.locator('#page')).not.toContainText(/NaN|undefined|null|Infinity/); }
});

test('Growth: ranges, the Bitcoin line and its memory, the table, a saved copy', async ({ page }) => {
  await tell('/_navy?saved=120');
  await on(page, 'growth');
  await expect(page.locator('.chart .px')).toHaveCount(1);
  const sw = page.getByRole('switch', { name: 'Bitcoin price' });
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('.chart .px')).toHaveCount(0);
  await expect(page.locator('#view')).not.toContainText('£');
  await page.reload();
  await settled(page);
  await expect(page.getByRole('switch', { name: 'Bitcoin price' })).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('switch', { name: 'Bitcoin price' }).click();
  await expect(page.locator('.chart .px')).toHaveCount(1);
  await page.getByText('Show as a table').click();
  await expect(page.locator('details.more tbody tr')).toHaveCount(30);
  for (const [r, n] of [['24h', 24], ['7d', 42], ['90d', 90], ['All', 121]]) {
    await page.getByRole('button', { name: r, exact: true }).click();
    await expect(page.locator('details.more tbody tr')).toHaveCount(n);     // the table stays open
  }
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save a copy of every day' }).click()]);
  expect(file.suggestedFilename()).toMatch(/^navy-office-totals-\d{4}-\d{2}-\d{2}\.json$/);
});

test('Growth: pointing at a day reads it out', async ({ page }) => {
  await on(page, 'growth');
  const box = await page.locator('.chart svg').first().boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('.tip')).toBeVisible();
  await expect(page.locator('.tip')).toContainText('Pro Bono');
  await page.mouse.move(5, 5);
  await expect(page.locator('.tip')).toBeHidden();
});

test('Growth: the arrow keys read the chart a day at a time', async ({ page }) => {
  await on(page, 'growth');
  await page.locator('.chart svg').first().focus();
  await page.keyboard.press('ArrowLeft');
  const last = await page.locator('.tip .w').textContent();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.tip .w')).not.toHaveText(last);
  await page.keyboard.press('Escape');
  await expect(page.locator('.tip')).toBeHidden();
});

test('flags: added as text, changed, and removed only when asked twice', async ({ page }) => {
  await on(page, 'growth');
  await page.getByRole('button', { name: 'Add a flag' }).click();
  await page.fill('.flagform [name=label]', '<img src=x onerror=alert(1)>');
  await page.locator('.flagform').getByRole('button', { name: 'Save' }).click();
  const row = page.locator('[data-row]', { hasText: '<img src=x' });
  await expect(row).toBeVisible();
  await expect(page.locator('.flag')).toHaveCount(4);
  expect(await page.locator('#view img').count()).toBe(0);
  await row.getByRole('button').click();
  await page.fill('.flagform [name=label]', 'Changed');
  await page.press('.flagform [name=label]', 'Enter');
  const now = page.locator('[data-row]', { hasText: 'Changed' });
  await expect(now).toBeVisible();
  await now.getByRole('button').click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.locator('.flag')).toHaveCount(4);                       // nothing gone yet
  await page.getByRole('button', { name: 'Remove for good?' }).click();
  await expect(page.locator('.flag')).toHaveCount(3);
});

test('an edited flag keeps the counts it carried', async ({ page }) => {
  await on(page, 'growth');
  const sent = page.waitForRequest((r) => r.method() === 'PUT');
  await page.getByRole('button', { name: 'Edit flag: Counts corrected' }).click();
  await page.fill('.flagform [name=note]', 'after the double count');
  await page.press('.flagform [name=note]', 'Enter');
  expect((await sent).postDataJSON()).toMatchObject({ label: 'Counts corrected', note: 'after the double count', probono_count: 12 });
});

test('Transfers: the key part never leaves the box; Find, Recheck, not in the list', async ({ page }) => {
  await tell('/_seed?tier=free&n=12&age=1');
  const id = '7c9e6679-7425-40de-944b-e07fc1f90ae7', far = '1b4e28ba-2fa1-41d2-883f-0016d3cca427';
  await tell(`/_seed?id=${id}&tier=free&age=3&drift=1`);
  await tell(`/_seed?id=${far}&tier=api&age=2&dock=0`);
  await on(page, 'transfers');
  const sent = [];
  page.on('request', (r) => sent.push(r.url() + JSON.stringify(r.headers())));
  const box = page.getByLabel('Find a transfer: paste its link or its ID');
  await box.evaluate((el, text) => { const d = new DataTransfer(); d.setData('text/plain', text); el.focus(); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, `https://share.refueler.io/?uuid=${id}#SECRETKEYPART`);
  await expect(box).not.toHaveValue(/SECRET|#/);
  await box.fill(`https://share.refueler.io/?uuid=${id}#SECRETKEYPART`);
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(page.locator('tr.on')).toContainText('7c9e6679');
  await page.getByRole('button', { name: 'Recheck 7c9e6679' }).click();
  await expect(page.locator('tr.on .check')).toContainText('The list is wrong in');
  await expect(page.locator('tr.on .wrong').first()).toContainText('In truth:');
  await box.fill(far);
  await box.press('Enter');
  await expect(page.locator('tr.on')).toContainText('Not in the list');
  await box.fill('7c9e6679');
  await box.press('Enter');
  await expect(page.locator('.msg').first()).not.toBeEmpty();               // eight characters aren't enough
  expect(sent.join('\n')).not.toContain('SECRET');
  expect(sent.filter((s) => s.split('{')[0].includes(id))).toEqual([]);     // never in an address
});

test('Status: the notice reads as people will see it, and a dropped word is never sent', async ({ page }) => {
  await on(page, 'status');
  await page.getByRole('button', { name: 'A fault' }).click();
  await page.getByRole('button', { name: 'Show the notice' }).click();
  await expect(page.locator('#view')).toContainText('Write what people should read.');
  await page.getByLabel('What people read').fill('Downloads are slow today.');
  await expect(page.locator('.say')).toHaveText('Downloads are slow today.');
  await page.getByRole('button', { name: 'Show the notice' }).click();
  await expect(page.locator('#view')).toContainText('Showing now: “Downloads are slow today.”');
  const at = await (await fetch(`${FAKE}/admin/status`, { headers: { 'X-Admin-Key': ADMIN } })).json();
  expect(at).toMatchObject({ state: 'degraded', message: 'Downloads are slow today.' });
  await page.getByRole('button', { name: 'None', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#view')).toContainText('Nothing is showing now.');
});

test('Lightning goes on and off, and leaves the notice alone', async ({ page }) => {
  await post('/admin/status', { state: 'degraded', message: 'Keep me' });
  await on(page, 'status');
  const was = await page.getByRole('button', { name: 'On', exact: true }).getAttribute('aria-pressed');
  await page.getByRole('button', { name: was === 'true' ? 'Off' : 'On', exact: true }).click();
  await expect(page.locator('#view')).toContainText(was === 'true' ? 'Lightning is off.' : 'Lightning is on.');
  await expect(page.locator('#view')).toContainText('Showing now: “Keep me”');
});

test('Sandbox: keys are shown once, as text', async ({ page }) => {
  await on(page, 'sandbox');
  await page.getByRole('button', { name: 'Make keys' }).click();
  await expect(page.locator('dl.q')).toContainText('rfs_test_live_made-up');
  await expect(page.locator('dl.q')).toContainText('25 test credits');
  await page.getByLabel('Test key').fill('something else');
  await page.getByRole('button', { name: 'Refill' }).click();
  await expect(page.locator('#view')).toContainText('it starts rfs_test_live_');
});

test('Cases: a look-up opens the next step, and the state survives a look elsewhere', async ({ page }) => {
  const id = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
  await tell(`/_seed?id=${id}&tier=free&age=1`);
  await on(page, 'cases');
  await page.fill('#rp-link', id);
  await page.click('#rp-lookup-btn');
  await expect(page.locator('#rp-card')).toContainText('3f2504e0');
  await page.getByRole('button', { name: 'Open a case for this link' }).click();
  await page.evaluate(() => { location.hash = 'storage'; });
  await settled(page);
  await page.evaluate(() => { location.hash = 'cases'; });
  await expect(page.locator('#rp-s-open')).toHaveAttribute('data-state', 'current');   // still where it was
});

/** Open a drill case for a link and stop at the step after it. */
async function openCase(page, id, category) {
  await tell(`/_seed?id=${id}&tier=free&age=1`);
  await on(page, 'cases');
  await page.fill('#rp-link', id);
  await page.click('#rp-lookup-btn');
  await page.getByRole('button', { name: 'Open a case for this link' }).click();
  await page.selectOption('#rp-new-training', { index: await page.locator('#rp-new-training option').evaluateAll((o) => o.findIndex((x) => /drill/i.test(x.textContent))) });
  await page.selectOption('#rp-new-route', 'report@');
  await page.selectOption('#rp-new-category', category);
  await page.click('#rp-new-submit');
}
const step = (page) => page.locator('.rp-step[data-state="current"]');

test('Cases: a whole drill, from the link to the printed record', async ({ page }) => {
  await page.addInitScript(() => { window.print = () => { window.printed = document.querySelector('#case-record').innerText; window.dispatchEvent(new Event('afterprint')); }; });
  const id = '9b2d1c44-6c1e-4f0a-8b7e-51c2f3a4d5e6';
  await openCase(page, id, 'fraud');
  await expect(step(page)).toHaveAttribute('id', 'rp-s-ack');
  await expect(page.locator('#rp-tpl-a')).not.toHaveValue('');
  await page.click('#rp-a-sent');
  await expect(step(page)).toHaveAttribute('id', 'rp-s-td');
  await expect(page.locator('#rp-td-btn')).toBeDisabled();
  await page.fill('#rp-td-confirm', '9b2d1c45');
  await expect(page.locator('#rp-td-btn')).toBeDisabled();                  // one character out
  await page.fill('#rp-td-confirm', '9b2d1c44');
  await page.click('#rp-td-btn');
  await expect(step(page)).toHaveAttribute('id', 'rp-s-close');
  await page.selectOption('#rp-close-decision', 'removed');
  await page.fill('#rp-close-reason', '<b>Copied shop</b> page');
  await page.selectOption('#rp-close-told', 'y');
  await page.selectOption('#rp-close-key', { index: 1 });
  await page.click('#rp-close-btn');
  await expect(step(page)).toHaveAttribute('id', 'rp-s-out');
  await page.click('#rp-b-sent');
  await expect(page.locator('#rp-finish')).toBeVisible();
  await page.click('#rp-record-btn');
  await expect.poll(() => page.evaluate(() => window.printed ?? '')).toContain('T-2026-001');
  const record = await page.evaluate(() => window.printed);
  expect(record).toContain('TRAINING SIMULATION');
  expect(record).toContain('<b>Copied shop</b> page');                      // as typed, never as markup
  expect(record).not.toContain(id);                                         // the first eight characters only
  await expect(page).toHaveTitle('Cases · Navy Office');
  await expect(page.locator('link[href*="case-record-page"]')).toHaveCount(0);
  await expect(page.locator('.nav .count')).toHaveCount(0);                 // closed, so nothing needs anyone
});

test('Cases: for child abuse or terrorism the take-down comes before the reply', async ({ page }) => {
  await openCase(page, 'a1b2c3d4-0000-4000-8000-00000000c5ea', 'csea');
  await expect(step(page)).toHaveAttribute('id', 'rp-s-td');
});

test('Print: one case alone, or the page without its sidebar', async ({ page }) => {
  await on(page, 'growth');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#side')).toBeHidden();
  await expect(page.locator('.chart svg').first()).toBeVisible();
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(255, 255, 255)');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('light');   // or Carbon prints black margins
});
