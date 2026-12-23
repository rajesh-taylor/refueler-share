/**
 * upload-clock.test.js — the time an upload's expiry is counted from (Share-Clock-1)
 *
 * Imports the browser's own frontend/upload-clock.js, as progress-helpers.test.js does.
 * The Worker refuses an expiry later than its own now + 7 days, with no slack.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { earlierSecs, siteDate, uploadNowSecs } from '../../frontend/upload-clock.js';

const SITE = 'Wed, 23 Dec 2026 23:09:33 GMT';
const T = Date.parse(SITE);

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('earlierSecs', () => {
  it('clock fast: the site\'s time', () => {
    expect(earlierSecs(T + 1100, SITE)).toBe(T / 1000);            // the Pixel, 1.1 s ahead
    expect(earlierSecs(T + 3 * 86400_000, SITE)).toBe(T / 1000);
  });
  it('clock slow: the device\'s time', () => {
    expect(earlierSecs(T - 90_000, SITE)).toBe(T / 1000 - 90);
  });
  it('clock exact: the same second, never a later one', () => {
    expect(earlierSecs(T, SITE)).toBe(T / 1000);
    expect(earlierSecs(T + 999, SITE)).toBe(T / 1000);
  });
  it('header missing or unreadable: the device\'s time', () => {
    for (const bad of [null, undefined, '', 'yesterday-ish']) {
      expect(earlierSecs(T + 1100, bad)).toBe(T / 1000 + 1);
    }
  });
});

describe('siteDate', () => {
  it('asks our own site afresh, sending nothing about the transfer', async () => {
    const f = vi.fn(async () => new Response(null, { headers: { Date: SITE } }));
    vi.stubGlobal('fetch', f);
    expect(await siteDate()).toBe(SITE);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, opts] = f.mock.calls[0];
    expect(url).toBe('/');
    expect(opts).toMatchObject({ method: 'HEAD', cache: 'no-store', credentials: 'omit' });
    expect(opts.headers).toBeUndefined();
    expect(opts.body).toBeUndefined();
  });
  it('no header, or no network: null, never a throw', async () => {
    vi.stubGlobal('fetch', async () => new Response(null));
    expect(await siteDate()).toBe(null);
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
    expect(await siteDate()).toBe(null);
  });
  it('an answer that never comes is given up on', async () => {
    vi.stubGlobal('fetch', (_u, { signal }) => new Promise((_, no) => {
      signal.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError')));
    }));
    expect(await siteDate(20)).toBe(null);
  });
});

describe('uploadNowSecs', () => {
  it('a fast device is brought back to the site\'s time', async () => {
    vi.useFakeTimers({ now: T + 1100, toFake: ['Date'] });
    vi.stubGlobal('fetch', async () => new Response(null, { headers: { Date: SITE } }));
    expect(await uploadNowSecs()).toBe(T / 1000);
  });
  it('without the header it is the device\'s time', async () => {
    vi.useFakeTimers({ now: T + 1100, toFake: ['Date'] });
    vi.stubGlobal('fetch', async () => { throw new TypeError('offline'); });
    expect(await uploadNowSecs()).toBe(T / 1000 + 1);
  });
});
