// growth.test.js — the Growth and Health routes, flags, release marks and the "not saved" alert
// (Navy-Office-Design-1 · 22 Dec 2026). Made-up figures only.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import worker from '../src/index.js';
import { buildGrowth } from '../src/handlers/growth.js';
import { buildHealth } from '../src/handlers/admin_health.js';
import { saveDailyTotals, DAY, DAY_PREFIX, dayName, EARLY_KEY, LAST_OK_KEY, pack, blank } from '../src/daily_totals.js';
import { HOURS_KEY } from '../src/btc_hours.js';
import { noteRelease, listReleases, PAST_RELEASES, SEEN_KEY } from '../src/release_marks.js';
import { runOpsCheck, TOTALS_STALE_SECONDS } from '../src/ops.js';
import { makeKv } from './helpers/kv-mock.js';
import { makeAE } from './helpers/ae-fake.js';
import { makeBucket } from './_r2_mock.js';
import { makeEnv, ctx, ORIGIN, ADMIN } from './helpers/api-fake.js';

const TODAY = Date.UTC(2027, 0, 12) / 1000;
const NOW = TODAY + 15 * 3600 + 600;                   // 12 Jan 2027, 15:10 UTC
const day = (n) => TODAY - n * DAY;
const sum = (rows, k, i) => rows.reduce((a, r) => a + (r[k]?.[i] ?? 0), 0);

let ae, release, outside;
beforeEach(() => {
  ae = makeAE(); outside = [];
  release = () => new Response(JSON.stringify({ manifest: { version: 'app-0123456789' } }));
  ae.requests = [{ t: day(1), bad: 0, n: 10 }];
  ae.done = [0, 1, 2, 40].map((d) => ({ t: day(d), e: 'credential_issue', k: 'free', n: 10 + d }));
  ae.other = [{ t: day(1), e: 'admin.testcred.issued', k: '', n: 6 }];
  ae.hourly = [
    { t: TODAY + 15 * 3600, e: 'credential_issue', k: 'free', n: 2 }, { t: TODAY + 13 * 3600, e: 'credential_issue', k: 'free', n: 3 },
    { t: TODAY + 13 * 3600, e: 'upload_finalise', k: 'citizen', n: 1 }, { t: day(1) + 3600, e: 'credential_issue', k: 'free', n: 50 },
  ];
  vi.stubGlobal('fetch', async (url, opts) => {
    const u = String(url);
    if (u === 'https://share.refueler.io/release.json') return release(opts);
    if (u.startsWith('https://sb.test')) return new Response('[]');
    const res = await ae.fetch(url, opts);
    if (res) return res;
    outside.push(u);
    throw new Error('no other request expected');
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const env = (o = {}) => ({ STATUS_KV: makeKv(), BUCKET: makeBucket(), CF_ACCOUNT_ID: 'a', CF_AE_TOKEN: 't', SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_KEY: 'x', ...o });
const save = (e, n, r) => e.STATUS_KV.put(DAY_PREFIX + dayName(day(n)), '', { metadata: pack({ ...blank(), ...r }) });

describe('GET /admin/growth', () => {
  it.each([['24h', 24, 3600], ['7d', 42, 14400], ['30d', 30, 86400], ['90d', 90, 86400]])('%s: %i steps, on the round hour, ending now', async (range, n, step) => {
    const g = await buildGrowth(env(), range, NOW);
    expect(g.rows).toHaveLength(n);
    expect(g.step).toBe(step);
    for (const [i, r] of g.rows.entries()) { expect(r.t % step).toBe(0); if (i) expect(r.t - g.rows[i - 1].t).toBe(step); }
    expect(g.rows.at(-1).t).toBeLessThanOrEqual(NOW);
    expect(g.rows.at(-1).t + step).toBeGreaterThan(NOW);
    expect(g.ae_available).toBe(true);
  });

  it('the same running total in every range: nothing lost at an edge, today counted once', async () => {
    const e = env();
    await saveDailyTotals(e, TODAY + 4 * 3600);         // yesterday and before are saved as well as in Analytics Engine
    const all = 10 + 11 + 12 + 50;
    for (const range of ['30d', '90d', 'all']) {
      const g = await buildGrowth(e, range, NOW);
      expect(g.base[0] + sum(g.rows, 'p', 0), range).toBe(all);
      expect(g.saved_days).toBe(88);
    }
    ae.hourly = ae.hourly.filter((r) => r.t !== day(1) + 3600);
    const h = await buildGrowth(e, '24h', NOW);
    expect(sum(h.rows, 'p', 0)).toBe(5);
    expect(h.base[0]).toBe(all - 5);
  });

  it('a saved day wins over Analytics Engine, which may already have dropped it', async () => {
    const e = env();
    await save(e, 1, { p: [100, 1, 2, 3] });
    const r = (await buildGrowth(e, '30d', NOW)).rows.at(-2);
    expect(r.p).toEqual([100, 1, 2, 3]);
  });

  it('own tests stay in their own column and out of the running total', async () => {
    const g = await buildGrowth(env(), '30d', NOW);
    expect(g.rows.at(-2).p[3]).toBe(6);
    expect(g.base).toHaveLength(3);
  });

  it('hours are folded into four-hour steps', async () => {
    const g = await buildGrowth(env(), '7d', NOW);
    expect(g.rows.at(-1)).toMatchObject({ t: TODAY + 12 * 3600, p: [5, 0, 0, 0], u: [0, 1, 0, 0] });
  });

  it('all: from the first day we know, early passes included', async () => {
    const e = env();
    await e.STATUS_KV.put(EARLY_KEY, JSON.stringify({ days: [{ day: '2026-09-24', free: 2, paid: 0, api: 0 }] }));
    const g = await buildGrowth(e, 'all', NOW);
    expect(g.first_day).toBe('2026-09-24');
    expect(g.rows[0]).toMatchObject({ t: Date.UTC(2026, 8, 24) / 1000, p: [2, 0, 0, 0], u: null, s: null });
    expect(g.rows[1].p).toBeNull();                    // a day nobody counted is unknown, not zero
    expect(g.rows.at(-1).p).toEqual([10, 0, 0, 0]);
  });

  it('nothing yet: thirty quiet days and no error', async () => {
    ae.done = []; ae.other = []; ae.hourly = [];
    const g = await buildGrowth(env(), 'all', NOW);
    expect(g.rows).toHaveLength(30);
    expect(g).toMatchObject({ base: [0, 0, 0], first_day: null, saved_days: 0, flags: [], price: { source: 'mempool.space', now: null } });
  });

  it('Analytics Engine down: saved days still show, today is unknown, and it says so', async () => {
    const e = env();
    await save(e, 1, { p: [100, 0, 0, 0] });
    ae.down.add('done');
    const g = await buildGrowth(e, '30d', NOW);
    expect(g.ae_available).toBe(false);
    expect(g.rows.at(-2).p[0]).toBe(100);
    expect(g.rows.at(-1).p).toBeNull();
    expect((await buildGrowth(e, '24h', NOW)).rows).toEqual([]);
  });

  it('the price: last of each step, from our own record; a day older than it from the saved day', async () => {
    const e = env(), H = Math.floor(NOW / 3600);
    await e.STATUS_KV.put(HOURS_KEY, JSON.stringify({ v: 1, first: H - 3, full: true, p: [30000, 31000, null, 32000] }));
    await save(e, 5, { b: 29000 });
    const h = await buildGrowth(e, '24h', NOW);
    expect(h.rows.slice(-4).map((r) => r.btc)).toEqual([30000, 31000, null, 32000]);
    expect(h.price.now).toEqual({ price: 32000, t: H * 3600 });
    const d = await buildGrowth(e, '30d', NOW);
    expect(d.rows.at(-1).btc).toBe(32000);
    expect(d.rows.at(-6).btc).toBe(29000);
    expect(d.rows.at(-7).btc).toBeNull();
  });

  it('never asks anyone but Analytics Engine', async () => {
    for (const range of ['24h', '7d', '30d', '90d', 'all']) await buildGrowth(env(), range, NOW);
    expect(outside).toEqual([]);
  });

  const call = (path, { method = 'GET', key = ADMIN, body } = {}, e = makeEnv({ CF_AE_TOKEN: 't', STATUS_KV: makeKv() })) =>
    worker.fetch(new Request(`${ORIGIN}${path}`, { method, headers: { ...(key ? { 'X-Admin-Key': key } : {}), 'Content-Type': 'application/json' }, body }), e, ctx);

  it('through the router: key needed, unknown range refused, default 30 days', async () => {
    expect((await call('/admin/growth', { key: null })).status).toBe(401);
    expect((await call('/admin/growth?range=1y')).status).toBe(400);
    expect((await call('/admin/growth?range=constructor')).status).toBe(400);
    const res = await call('/admin/growth');
    expect(res.status).toBe(200);
    expect((await res.json()).range).toBe('30d');
    expect((await call('/admin/health', { key: null })).status).toBe(401);
    expect((await call('/admin/health')).status).toBe(200);
  });

  it('the two old chart routes are gone', async () => {
    for (const p of ['/admin/growth-snapshot', '/admin/btc-price']) expect((await call(p)).status, p).toBe(404);
  });

  describe('flags: PUT /admin/news-events/:id', () => {
    const helper = 'helper-key-for-tests-only-0123456789';
    let e;
    const events = () => JSON.parse(e.STATUS_KV._store.get('admin:news_events'));
    beforeEach(async () => {
      e = makeEnv({ CF_AE_TOKEN: 't', STATUS_KV: makeKv(), HELPER_KEY: helper });
      await e.STATUS_KV.put('admin:news_events', JSON.stringify([
        { id: 'a', date: '2026-12-03', label: 'One', note: 'kept', created_at: 5 }, { id: 'b', date: '2026-12-04', label: 'Two', note: '', created_at: 6 }]));
    });
    const put = (id, body, key) => call(`/admin/news-events/${id}`, { method: 'PUT', key, body: typeof body === 'string' ? body : JSON.stringify(body) }, e);

    it('changes the entry in place; id and created_at can\'t be changed', async () => {
      const res = await put('a', { date: '2026-12-05', label: 'New', note: 'n', id: 'zz', created_at: 1, extra: 'x' });
      expect(res.status).toBe(200);
      expect(events()).toEqual([{ id: 'a', date: '2026-12-05', label: 'New', note: 'n', created_at: 5 }, { id: 'b', date: '2026-12-04', label: 'Two', note: '', created_at: 6 }]);
      expect((await buildGrowth(e, '30d', NOW)).flags.map((f) => f.label)).toEqual(['Two', 'New']);
    });

    it.each([
      ['unknown id', 'zz', { date: '2026-12-05', label: 'x' }, undefined, 404],
      ['no date', 'a', { label: 'x' }, undefined, 400],
      ['a day that does not exist', 'a', { date: '2026-02-31', label: 'x' }, undefined, 400],
      ['another shape of date', 'a', { date: '5/12/2026', label: 'x' }, undefined, 400],
      ['nothing in it', 'a', { date: '2026-12-05' }, undefined, 400],
      ['not JSON', 'a', '{', undefined, 400],
      ['null', 'a', 'null', undefined, 400],
      ['the wrong key', 'a', { date: '2026-12-05', label: 'x' }, 'wrong', 401],
      ['the helper\'s key', 'a', { date: '2026-12-05', label: 'x' }, helper, 401],
    ])('%s: refused, nothing changes', async (_, id, body, key, status) => {
      const before = events();
      expect((await put(id, body, key ?? ADMIN)).status).toBe(status);
      expect(events()).toEqual(before);
    });

    it('adding and removing still work, with the same date check', async () => {
      const add = (body) => call('/admin/news-events', { method: 'POST', body: JSON.stringify(body) }, e);
      expect((await add({ date: '2026-02-31', label: 'x' })).status).toBe(400);
      expect((await add({ date: '2026-12-06', label: 'Three' })).status).toBe(201);
      expect((await call('/admin/news-events/a', { method: 'DELETE' }, e)).status).toBe(200);
      expect(events().map((x) => x.label)).toEqual(['Two', 'Three']);
    });
  });
});

describe('GET /admin/health', () => {
  it('counts and speeds, every four hours; a stretch with no downloads has no speed', async () => {
    const t = Math.floor(NOW / 14400) * 14400;
    ae.health = {
      series: [{ t, slow: 410.4, n: 9 }, { t: t - 14400, slow: 0, n: 0 }], day: [{ typical: 148.2, slow: 412, n: 9 }],
      requests24: [{ bad: '7', n: '1812' }], passes: [{ k: 'credential_double_spend', n: 2 }],
      browser: [{ k: 'decrypt', n: 1 }], server: [{ e: 'meta', s: 410, n: 4 }],
    };
    const h = await buildHealth(env(), NOW);
    expect(h.first_byte).toHaveLength(42);
    expect(h.first_byte.at(-1)).toEqual({ t, slow: 410, n: 9 });
    expect(h.first_byte.at(-2)).toEqual({ t: t - 14400, slow: null, n: 0 });
    expect(h).toMatchObject({ ae_available: true, day: { typical: 148, slow: 412, n: 9 }, requests: { failed: 7, total: 1812 },
      passes: { reused: 2, bad_signature: 0 }, browser: [{ context: 'decrypt', n: 1 }], server: [{ endpoint: 'meta', status: 410, n: 4 }] });
  });

  it('one failed question spoils one part, and is not a zero', async () => {
    ae.down.add('requests24');
    const h = await buildHealth(env(), NOW);
    expect(h.ae_available).toBe(false);
    expect(h.requests).toBeNull();
    expect(h.passes).toEqual({ reused: 0, bad_signature: 0 });
    expect(h.day).toEqual({ typical: null, slow: null, n: 0 });
  });
});

describe('release marks', () => {
  it('a new version is noted once, with the time it was first seen', async () => {
    const e = env();
    expect(await noteRelease(e, NOW)).toBe('app-0123456789');
    expect(await noteRelease(e, NOW + 3600)).toBeNull();
    expect((await listReleases(e)).at(-1)).toEqual({ version: 'app-0123456789', t: NOW });
    expect(await listReleases(e)).toHaveLength(PAST_RELEASES.length + 1);
  });

  it('a version we already list, or go back to, is not a new release', async () => {
    const e = env();
    await noteRelease(e, NOW);
    release = () => new Response(JSON.stringify({ manifest: { version: PAST_RELEASES[3].version } }));
    expect(await noteRelease(e, NOW + 3600)).toBeNull();
    expect(JSON.parse(e.STATUS_KV._store.get(SEEN_KEY)).list).toHaveLength(1);
  });

  it.each([
    ['not JSON', () => new Response('<html>')], ['no version', () => new Response('{"manifest":{}}')], ['null', () => new Response('null')],
    ['an odd version', () => new Response(JSON.stringify({ manifest: { version: 'app-<b>x</b>' } }))],
    ['a number', () => new Response(JSON.stringify({ manifest: { version: 5 } }))],
    ['a redirect', () => new Response(null, { status: 302, headers: { Location: 'https://elsewhere.test/' } })],
    ['500', () => new Response('', { status: 500 })], ['too large', () => new Response(JSON.stringify({ manifest: { version: 'app-0123456789' }, x: 'x'.repeat(300_000) }))],
    ['a timeout', () => { throw new DOMException('t', 'TimeoutError'); }],
  ])('%s: ignored', async (_, r) => {
    release = r;
    const e = env();
    expect(await noteRelease(e, NOW)).toBeNull();
    expect(e.STATUS_KV._store.size).toBe(0);
  });

  it('the fixed list: 21, in order, each a real version', () => {
    expect(PAST_RELEASES).toHaveLength(21);
    PAST_RELEASES.forEach((r, i) => { expect(r.version).toMatch(/^app-[0-9a-f]{10}$/); if (i) expect(r.t).toBeGreaterThan(PAST_RELEASES[i - 1].t); });
  });
});

describe('the "daily totals not saved" email', () => {
  const mailEnv = async (lastOk) => {
    const sent = [], e = env({ EMAIL: { send: async (m) => { sent.push(m); } }, OPS_ALERT_TO: 'ops@example.test', OPS_MAIL_FROM: 'alerts@mail.example.test' });
    await e.STATUS_KV.put('ops:hello', '1');
    await e.STATUS_KV.put('ops:sweep_last_ok', String(NOW));
    if (lastOk) await e.STATUS_KV.put(LAST_OK_KEY, String(lastOk));
    return { e, sent };
  };

  it('three days without a save: one email, once a day', async () => {
    const { e, sent } = await mailEnv(NOW - TOTALS_STALE_SECONDS - 60);
    await runOpsCheck(e, NOW);
    await runOpsCheck(e, NOW + 3600);
    expect(sent.map((m) => m.subject)).toEqual(['Share: Daily totals not saved']);
    await e.STATUS_KV.put('ops:sweep_last_ok', String(NOW + DAY));
    await runOpsCheck(e, NOW + DAY);
    expect(sent).toHaveLength(2);
  });

  it('two nights missed: quiet. A brand-new Worker counts from its first check', async () => {
    const a = await mailEnv(NOW - 2 * DAY);
    await runOpsCheck(a.e, NOW);
    expect(a.sent).toEqual([]);
    const b = await mailEnv();
    await runOpsCheck(b.e, NOW);
    expect(b.sent).toEqual([]);
    expect(b.e.STATUS_KV._store.get(LAST_OK_KEY)).toBe(String(NOW));
  });
});

describe('the hourly run', () => {
  it('at 04:15 the day is saved; at any other hour it isn\'t', async () => {
    for (const [hour, saved] of [[3, 0], [4, 88], [5, 0]]) {
      const e = env();
      await worker.scheduled({ cron: '15 * * * *', scheduledTime: Date.UTC(2027, 0, 12, hour, 15) }, e, {});
      expect([...e.STATUS_KV._store.keys()].filter((k) => k.startsWith(DAY_PREFIX)).length, `${hour}:15`).toBe(saved);
      expect(e.STATUS_KV._store.has(SEEN_KEY)).toBe(true);
    }
  });
});
