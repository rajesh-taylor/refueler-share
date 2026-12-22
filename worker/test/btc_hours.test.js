// btc_hours.test.js — the hourly Bitcoin price (Navy-Office-Design-1 · 22 Dec 2026).
// Every answer here is made up; nothing leaves the test.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { refreshHours, readHours, priceIn, latestPrice, cleanPrice, HOURS_KEY, PAUSE_KEY, KEEP_HOURS, FILL_PER_RUN } from '../src/btc_hours.js';
import { makeKv } from './helpers/kv-mock.js';

const NOW = 1_800_000_000 + 900;             // quarter past an hour
const H = Math.floor(NOW / 3600);
const reply = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

let calls, answer;
beforeEach(() => {
  calls = [];
  answer = { now: () => reply({ time: NOW - 60, USD: 45381, GBP: 35560.4 }), all: () => reply({ prices: [] }), at: () => reply({ prices: [] }) };
  vi.stubGlobal('fetch', async (url, opts) => {
    const u = new URL(url);
    calls.push({ url: String(url), opts });
    if (u.pathname.endsWith('/prices')) return answer.now();
    const t = u.searchParams.get('timestamp');
    return t ? answer.at(Number(t)) : answer.all();
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const env = (rec) => { const e = { STATUS_KV: makeKv() }; if (rec) e.STATUS_KV._store.set(HOURS_KEY, JSON.stringify(rec)); return e; };
const saved = (e) => JSON.parse(e.STATUS_KV._store.get(HOURS_KEY) ?? 'null');
const full = (p, first = H - p.length) => ({ v: 1, first, full: true, p });

describe('what we send', () => {
  it('a plain GET to mempool.space: generic name, redirects not followed, a time limit, nothing of ours', async () => {
    await refreshHours(env(), NOW);
    expect(calls.map((c) => c.url)).toEqual(['https://mempool.space/api/v1/prices', 'https://mempool.space/api/v1/historical-price?currency=GBP']);
    for (const { opts } of calls) {
      expect(opts.headers).toEqual({ Accept: 'application/json', 'User-Agent': 'price-display/1.0' });
      expect(opts.redirect).toBe('manual');
      expect(opts.signal).toBeInstanceOf(AbortSignal);
      expect(opts.body).toBeUndefined();
    }
  });
});

describe('a good run', () => {
  it('first run: whole pounds, the last 90 days of the history, nothing older or out of range', async () => {
    const at = (h, GBP) => ({ time: h * 3600, GBP, USD: 1 });
    answer.all = () => reply({ prices: [at(H - 1, 35400.6), at(H - 2, 'nope'), at(H - 3, 35200), at(H - KEEP_HOURS, 60000), at(H + 5, 1e6), at(H - 4, -1), at(H - 5, 1e9), null] });
    const e = env();
    await refreshHours(e, NOW);
    expect(saved(e)).toEqual({ v: 1, first: H - 3, full: true, p: [35200, 0, 35401, 35560] });
  });

  it('next run: one request, the price added; the same hour again replaces it', async () => {
    const e = env(full([35000]));
    await refreshHours(e, NOW);
    expect(calls).toHaveLength(1);
    expect(saved(e).p).toEqual([35000, 35560]);
    answer.now = () => reply({ time: NOW, GBP: 35700 });
    await refreshHours(e, NOW + 60);
    expect(saved(e).p).toEqual([35000, 35700]);
  });

  it('keeps 90 days and no more', async () => {
    const e = env(full(Array(KEEP_HOURS).fill(35000)));
    await refreshHours(e, NOW);
    expect(saved(e).p).toHaveLength(KEEP_HOURS);
    expect(saved(e).first).toBe(H - KEEP_HOURS + 1);
  });

  it('gaps: three at most a run, newest first, each asked for by its own hour', async () => {
    answer.at = (t) => reply({ prices: [{ time: Math.floor(t / 3600) * 3600, GBP: 34000 }] });
    const e = env(full([35000, null, null, null, null, 35001]));
    await refreshHours(e, NOW);
    expect(calls).toHaveLength(1 + FILL_PER_RUN);
    expect(calls[1].url).toBe(`https://mempool.space/api/v1/historical-price?currency=GBP&timestamp=${(H - 2) * 3600 + 3599}`);
    expect(saved(e).p).toEqual([35000, null, 34000, 34000, 34000, 35001, 35560]);
    await refreshHours(e, NOW);
    expect(saved(e).p).toEqual([35000, 34000, 34000, 34000, 34000, 35001, 35560]);
  });

  it('an hour they have no price for is marked and not asked again', async () => {
    answer.at = () => reply({ prices: [{ time: (H - 40) * 3600, GBP: 34000 }] });   // some other hour
    const e = env(full([35000, null]));
    await refreshHours(e, NOW);
    expect(saved(e).p).toEqual([35000, 0, 35560]);
    calls.length = 0;
    await refreshHours(e, NOW);
    expect(calls).toHaveLength(1);
  });
});

describe('a bad answer changes nothing', () => {
  const page = '<html>busy</html>';
  it.each([
    ['500', () => reply('', 500)],
    ['a redirect', () => new Response(null, { status: 302, headers: { Location: 'https://elsewhere.test/' } })],
    ['a web page', () => reply(page)],
    ['text as the price', () => reply({ time: NOW, GBP: '35560' })],
    ['HTML as the price', () => reply({ time: NOW, GBP: '<img src=x>' })],
    ['a price of 999', () => reply({ time: NOW, GBP: 999 })],
    ['a price over ten million', () => reply({ time: NOW, GBP: 10_000_001 })],
    ['no price', () => reply({ time: NOW })],
    ['a price from yesterday', () => reply({ time: NOW - 86400, GBP: 35000 })],
    ['a huge answer', () => reply(JSON.stringify({ time: NOW, GBP: 35000, pad: 'x'.repeat(5000) }))],
    ['a timeout', () => { throw new DOMException('timed out', 'TimeoutError'); }],
  ])('%s', async (_, now) => {
    answer.now = now;
    const e = env(full([35000]));
    await refreshHours(e, NOW);
    expect(saved(e)).toEqual(full([35000]));
    expect(e.STATUS_KV._store.has(PAUSE_KEY)).toBe(false);
  });

  it('the history fails: kept out, asked again next hour', async () => {
    answer.all = () => reply('', 502);
    const e = env();
    await refreshHours(e, NOW);
    expect(saved(e)).toEqual({ v: 1, first: H, full: false, p: [35560] });
    await refreshHours(e, NOW);
    expect(calls.filter((c) => c.url.endsWith('currency=GBP'))).toHaveLength(2);
  });

  it.each([429, 403])('%i: no request at all for 24 hours, then it starts again', async (status) => {
    answer.now = () => reply('', status);
    const e = env();
    await refreshHours(e, NOW);
    expect(calls).toHaveLength(1);                         // the history isn't asked for either
    expect(e.STATUS_KV._meta.get(PAUSE_KEY).expirationTtl).toBe(86400);
    answer.now = () => reply({ time: NOW + 86401, GBP: 35000 });
    await refreshHours(e, NOW + 86000);
    expect(calls).toHaveLength(1);
    await refreshHours(e, NOW + 86401);
    expect(calls.length).toBeGreaterThan(1);
  });

  it('never throws, even when KV does', async () => {
    const e = env();
    e.STATUS_KV.get = async () => { throw new Error('down'); };
    await expect(refreshHours(e, NOW)).resolves.toEqual({ asked: 0, stored: 0 });
  });
});

describe('reading', () => {
  it('a record that is not one is refused; a bad number inside one is dropped', async () => {
    for (const r of ['x', null, { v: 2 }, { v: 1, first: -1, p: [] }, { v: 1, first: 1.5, p: [] }, { v: 1, first: 1, p: 'x' }, { v: 1, first: 1, p: Array(9999).fill(1) }]) {
      expect(await readHours(env(r))).toBeNull();
    }
    expect((await readHours(env({ v: 1, first: 5, full: true, p: [35000, '<b>', 12, 0] }))).p).toEqual([35000, null, null, 0]);
  });

  it('priceIn is the last price in the window; latestPrice is fresh or null', () => {
    const rec = { first: H - 3, full: true, p: [1000, 2000, 0, null] };
    expect(priceIn(rec, (H - 3) * 3600, H * 3600)).toBe(2000);
    expect(priceIn(rec, (H - 1) * 3600, (H + 1) * 3600)).toBeNull();
    expect(priceIn(null, 0, 1)).toBeNull();
    expect(latestPrice(rec, NOW)).toEqual({ price: 2000, t: (H - 2) * 3600 });
    expect(latestPrice(rec, NOW + 3 * 3600)).toBeNull();
    expect(latestPrice(null, NOW)).toBeNull();
  });

  it('cleanPrice takes numbers only', () => {
    for (const v of ['35000', NaN, Infinity, null, undefined, {}, [35000], true]) expect(cleanPrice(v), String(v)).toBeNull();
    expect(cleanPrice(35000.5)).toBe(35001);
  });
});
