// daily_totals.test.js — a few whole numbers a day, kept for good (Navy-Office-Design-1 · 22 Dec 2026)

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { saveDailyTotals, readDays, readEarly, pack, blank, dayName, validDay, DAY, DAY_PREFIX, EARLY_KEY, LAST_OK_KEY, FILL_DAYS, MAX_ROWS } from '../src/daily_totals.js';
import { HOURS_KEY } from '../src/btc_hours.js';
import { makeKv } from './helpers/kv-mock.js';
import { makeAE } from './helpers/ae-fake.js';
import { makeBucket, transfer, complete, U } from './_r2_mock.js';

const MIDNIGHT = Date.UTC(2027, 0, 12) / 1000;
const NOW = MIDNIGHT + 4 * 3600 + 900;               // 12 Jan 2027, 04:15 UTC
const day = (n) => MIDNIGHT - n * DAY;               // n days before today
const GIB = 1024 ** 3;

let ae, citizens;
beforeEach(() => {
  ae = makeAE();
  ae.requests = [{ t: day(1), bad: 1, n: 200 }, { t: day(2), bad: '0', n: '50' }];
  ae.done = [
    { t: day(1), e: 'credential_issue', k: 'free', n: 5 }, { t: day(1), e: 'credential_issue', k: 'citizen', n: 2 },
    { t: day(1), e: 'credential_issue', k: 'rate_limited', n: 9 },
    { t: day(1), e: 'api_credential_issue', k: 'api', n: 3 }, { t: day(1), e: 'api_credential_issue', k: 'timed', n: 3 },
    { t: day(3), e: 'api_credential_issue', k: 'free', n: 4 },        // the second row of an older pass
    { t: day(1), e: 'upload_finalise', k: 'max', n: 1 },              // a tier name from before Stripe-Account-1
    { t: day(1), e: 'download_tier', k: 'free', n: '6' }, { t: day(1), e: 'download_done', k: 'test', n: 2 },
    { t: day(0), e: 'credential_issue', k: 'free', n: 70 },           // today: not finished
    { t: day(FILL_DAYS + 1), e: 'credential_issue', k: 'free', n: 80 },  // a part day
  ];
  ae.other = [{ t: day(1), e: 'admin.testcred.issued', k: '', n: 4 }, { t: day(1), e: 'client_error', k: 'decrypt', n: 1 }];
  citizens = () => new Response(JSON.stringify([{ tier: 'citizen' }, { tier: 'citizen' }]));
  vi.stubGlobal('fetch', async (url, opts) => {
    if (String(url).startsWith('https://sb.test/')) return citizens(String(url));
    const res = await ae.fetch(url, opts);
    if (res) return res;
    throw new Error(`unexpected request: ${url}`);
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const env = (o = {}) => ({ STATUS_KV: makeKv(), BUCKET: makeBucket(), CF_ACCOUNT_ID: 'a', CF_AE_TOKEN: 't', SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_KEY: 'x', ...o });
const rec = (e, n) => JSON.parse(e.STATUS_KV._store.get(DAY_PREFIX + dayName(day(n))) ?? 'null');
const savedNames = (e) => [...e.STATUS_KV._store.keys()].filter((k) => k.startsWith(DAY_PREFIX)).sort();

describe('the first run', () => {
  it('saves 88 finished days, not today and not the part day at the far end', async () => {
    const e = env();
    expect(await saveDailyTotals(e, NOW)).toEqual({ saved: 88, missing: 0, ok: true });
    const names = savedNames(e);
    expect(names).toHaveLength(88);
    expect(names[0]).toBe('totals:d:2026-10-16');
    expect(names.at(-1)).toBe('totals:d:2027-01-11');
    expect(e.STATUS_KV._store.get(LAST_OK_KEY)).toBe(String(NOW));
  });

  it('puts each count in its own column, once', async () => {
    const e = env();
    await saveDailyTotals(e, NOW);
    expect(rec(e, 1)).toEqual({ v: 1, p: [5, 2, 3, 4], u: [0, 1, 0, 0], s: [6, 0, 0, 0], d: [0, 0, 0, 2], x: 1, e: [1, 200], c: 2, m: 48, l: 0, g: 0, b: null });
    expect(rec(e, 3).p).toEqual([0, 0, 0, 0]);
    expect(rec(e, 88)).toEqual({ v: 1, ...blank(), c: null, m: null, l: null, g: null, b: null });
  });

  it('no expiry; the same record in the metadata, well under the 1,024-byte limit', async () => {
    const e = env();
    await saveDailyTotals(e, NOW);
    const m = e.STATUS_KV._meta.get(DAY_PREFIX + '2027-01-11');
    expect(m.expirationTtl).toBeUndefined();
    expect(m.metadata).toEqual(rec(e, 1));
    expect(JSON.stringify(m.metadata).length).toBeLessThan(300);
  });

  it('asks Analytics Engine three questions, not one a day', async () => {
    await saveDailyTotals(env(), NOW);
    expect(ae.calls.map((c) => c.kind).sort()).toEqual(['done', 'other', 'requests']);
    for (const c of ae.calls) expect(c.sql).toContain('SUM(_sample_interval)');
  });
});

describe('after that', () => {
  it('a second run writes no day and asks nothing', async () => {
    const e = env();
    await saveDailyTotals(e, NOW);
    ae.calls.length = 0;
    const put = vi.spyOn(e.STATUS_KV, 'put');
    expect(await saveDailyTotals(e, NOW + 60)).toEqual({ saved: 0, missing: 0, ok: true });
    expect(ae.calls).toHaveLength(0);
    expect(put.mock.calls.map(([k]) => k)).toEqual([LAST_OK_KEY]);
  });

  it('one missing day is filled in; the others are never touched, even when the counts have changed', async () => {
    const e = env();
    await saveDailyTotals(e, NOW);
    await e.STATUS_KV.delete(DAY_PREFIX + dayName(day(2)));
    ae.done = [{ t: day(2), e: 'credential_issue', k: 'free', n: 7 }, { t: day(1), e: 'credential_issue', k: 'free', n: 999 }];
    expect((await saveDailyTotals(e, NOW)).saved).toBe(1);
    expect(rec(e, 2).p[0]).toBe(7);
    expect(rec(e, 1).p[0]).toBe(5);
  });

  it('a day whose record can\'t be read is still never written over', async () => {
    const e = env();
    const key = DAY_PREFIX + dayName(day(1));
    await e.STATUS_KV.put(key, 'damaged');
    await saveDailyTotals(e, NOW);
    expect(e.STATUS_KV._store.get(key)).toBe('damaged');
  });

  it('live figures go on yesterday only; a day filled in later has none', async () => {
    const e = env();
    await saveDailyTotals(e, NOW + 2 * DAY);         // two nights missed
    const names = savedNames(e);
    expect(JSON.parse(e.STATUS_KV._store.get(names.at(-1)))).toMatchObject({ c: 2, m: 48, l: 0 });
    expect(JSON.parse(e.STATUS_KV._store.get(names.at(-2)))).toMatchObject({ c: null, m: null, l: null, g: null });
  });
});

describe('a failed question is never a zero', () => {
  it.each(['done', 'other', 'requests'])('%s fails: nothing is written, not even "last saved"', async (kind) => {
    const e = env();
    ae.down.add(kind);
    expect(await saveDailyTotals(e, NOW)).toEqual({ saved: 0, missing: 88, ok: false });
    expect(e.STATUS_KV._store.size).toBe(0);
  });

  it('no token, an empty quarter, an unreadable number, or a cut-off answer: nothing is written', async () => {
    const run = async (e = env()) => { const r = await saveDailyTotals(e, NOW); expect(r.ok).toBe(false); expect(e.STATUS_KV._store.size).toBe(0); };
    await run(env({ CF_AE_TOKEN: undefined }));
    const { requests, done } = ae;
    ae.requests = []; await run(); ae.requests = requests;
    ae.done = [{ t: day(1), e: 'credential_issue', k: 'free', n: '5; DROP' }]; await run();
    ae.done = Array.from({ length: MAX_ROWS }, () => done[0]); await run();
  });

  it('subscribers or storage unavailable: the day is saved with those figures empty', async () => {
    citizens = () => new Response('no', { status: 500 });
    const e = env({ BUCKET: { list: async () => { throw new Error('down'); } } });
    await saveDailyTotals(e, NOW);
    expect(rec(e, 1)).toMatchObject({ p: [5, 2, 3, 4], c: null, m: null, l: null, g: null });
  });
});

describe('nothing that points at a person or a transfer', () => {
  const held = (n, size) => {
    const seed = {};
    for (let i = 1; i <= n; i++) {
      Object.assign(seed, transfer(U(i), { manifest: complete(U(i), { tier: 'free', expiry_timestamp: NOW + DAY, file_name: 'secret.pdf' }) }));
      seed[`${U(i)}/0000`].size = size;
    }
    return makeBucket(seed);
  };

  it('three live transfers: whole GB; one or two: left out, as it would be the size of one', async () => {
    const three = env({ BUCKET: held(3, 1.4 * GIB) });
    await saveDailyTotals(three, NOW);
    expect(rec(three, 1)).toMatchObject({ l: 3, g: 4 });
    const one = env({ BUCKET: held(1, 7 * GIB) });
    await saveDailyTotals(one, NOW);
    expect(rec(one, 1)).toMatchObject({ l: 1, g: null });
  });

  it('a saved record is digits, brackets and one-letter names: no text can get in', async () => {
    const e = env({ BUCKET: held(3, GIB) });
    ae.done.push({ t: day(1), e: 'credential_issue', k: '203.0.113.9', n: 1 }, { t: day(1), e: 'download_tier', k: U(1), n: 1 });
    await saveDailyTotals(e, NOW);
    for (const k of savedNames(e)) expect(e.STATUS_KV._store.get(k)).toMatch(/^\{("[a-z]":(\d+|null|\[\d+(,\d+)*\]),?)+\}$/);
  });

  it('pack refuses anything but whole numbers and drops everything it doesn\'t know', () => {
    const good = { v: 1, p: [1, 2, 3, 4], u: [0, 0, 0, 0], s: [0, 0, 0, 0], d: [0, 0, 0, 0], x: 0, e: [0, 1] };
    expect(pack({ ...good, ip: '203.0.113.9', c: 'x', b: 1.5 })).toEqual({ ...good, c: null, m: null, l: null, g: null, b: null });
    for (const bad of [{ p: ['1', 2, 3, 4] }, { p: [1, 2, 3] }, { x: -1 }, { x: 1.5 }, { e: [1] }, { u: null }, { d: [NaN, 0, 0, 0] }]) expect(pack({ ...good, ...bad })).toBeNull();
    for (const v of [null, 'x', 5, []]) expect(pack(v)).toBeNull();
  });
});

describe('midnight and the price', () => {
  it('a run just before midnight UTC does not save that day; just after, it does', async () => {
    const a = env(); await saveDailyTotals(a, MIDNIGHT - 1);
    expect(savedNames(a).at(-1)).toBe('totals:d:2027-01-10');
    const b = env(); await saveDailyTotals(b, MIDNIGHT);
    expect(savedNames(b).at(-1)).toBe('totals:d:2027-01-11');
  });

  it('the Bitcoin figure is the last price inside that UTC day', async () => {
    const e = env(), first = day(1) / 3600;
    await e.STATUS_KV.put(HOURS_KEY, JSON.stringify({ v: 1, first: first - 1, full: true, p: [30000, ...Array(22).fill(31000), 32000, null, 40000] }));
    await saveDailyTotals(e, NOW);
    expect(rec(e, 1).b).toBe(32000);
    expect(rec(e, 2).b).toBe(30000);
    expect(rec(e, 3).b).toBeNull();
  });
});

describe('reading', () => {
  it('oldest first, over more than one page; anything that is not a record is left out', async () => {
    const e = env(), one = pack({ ...blank(), v: 1 });
    for (let i = 0; i < 1005; i++) { const k = DAY_PREFIX + dayName(day(1 + i)); await e.STATUS_KV.put(k, '', { metadata: one }); }
    await e.STATUS_KV.put(`${DAY_PREFIX}2026-02-31`, '', { metadata: one });
    await e.STATUS_KV.put(`${DAY_PREFIX}2020-01-01`, '', { metadata: { v: 1, p: '<b>' } });
    const days = await readDays(e);
    expect(days).toHaveLength(1005);
    expect(days.at(-1).day).toBe('2027-01-11');
    expect(days[0].day < days[1].day).toBe(true);
  });

  it('validDay', () => {
    expect(validDay('2026-12-22')).toBe(true);
    for (const v of ['2026-02-31', '2026-13-01', '22/12/2026', '', null, 20261222]) expect(validDay(v), String(v)).toBe(false);
  });

  it('early days: only before the first saved one, only real days and whole numbers', async () => {
    const e = env();
    await e.STATUS_KV.put(EARLY_KEY, JSON.stringify({ what: 'x', days: [
      { day: '2026-09-25', free: 3, paid: 1, api: 0 }, { day: '2026-09-24', free: 2 }, { day: '2026-10-16', free: 9 },
      { day: '2026-02-31', free: 1 }, { day: '2026-09-26', free: '5' }, { day: '2026-09-27', free: -1 }, null,
    ] }));
    expect(await readEarly(e, '2026-10-16')).toEqual([{ day: '2026-09-24', p: [2, 0, 0, 0] }, { day: '2026-09-25', p: [3, 1, 0, 0] }]);
    for (const bad of ['not json', '[]', '{"days":"x"}', '5']) { await e.STATUS_KV.put(EARLY_KEY, bad); expect(await readEarly(e)).toEqual([]); }
  });
});
