/**
 * progress-helpers.test.js — time left, speed and retry waits (Share-Progress-1)
 *
 * Imports the browser's own frontend/progress.js, as part-crypto.test.js does.
 */
import { describe, it, expect, vi } from 'vitest';
import { RETRY_DELAYS_MS, timeLeftText, makeRateMeter, makeSteadyProgress, progressBytesText } from '../../frontend/progress.js';

describe('RETRY_DELAYS_MS', () => {
  it('never waits more than 10 s, about 2 min in all', () => {
    expect(Math.max(...RETRY_DELAYS_MS)).toBe(10_000);
    const total = RETRY_DELAYS_MS.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(110_000);
    expect(total).toBeLessThanOrEqual(130_000);
  });
});

describe('timeLeftText', () => {
  it('rounds seconds up to 10, at least 10', () => {
    expect(timeLeftText(0)).toBe('about 10 s left');
    expect(timeLeftText(3)).toBe('about 10 s left');
    expect(timeLeftText(36)).toBe('about 40 s left');
    expect(timeLeftText(49)).toBe('about 50 s left');
  });
  it('minutes from 50 s, hours from 60 min', () => {
    expect(timeLeftText(50)).toBe('about 1 min left');
    expect(timeLeftText(56)).toBe('about 1 min left');
    expect(timeLeftText(170)).toBe('about 3 min left');
    expect(timeLeftText(3569)).toBe('about 59 min left');
    expect(timeLeftText(3600)).toBe('about 1 h 0 min left');
    expect(timeLeftText(4200)).toBe('about 1 h 10 min left');
  });
  it('says nothing for a bad figure', () => {
    expect(timeLeftText(NaN)).toBe('');
    expect(timeLeftText(Infinity)).toBe('');
    expect(timeLeftText(-1)).toBe('');
  });
});

describe('makeRateMeter', () => {
  it('waits for 5 s of bytes, then uses the speed', () => {
    const m = makeRateMeter();
    m.add(0, 0);
    m.add(4e6, 4000);
    expect(m.left(100e6, 4000)).toBe('');                 // under 5 s
    m.add(5e6, 5000);
    expect(m.left(60e6, 5000)).toBe('about 1 min left');  // 1 MB/s
    expect(m.rate(5000)).toBe(1e6);
  });
  it('uses the last 10 s only', () => {
    const m = makeRateMeter();
    m.add(0, 0);
    m.add(1e6, 10_000);                                   // slow start: 0.1 MB/s
    for (let t = 11_000; t <= 30_000; t += 1000) m.add(1e6 + (t - 10_000) * 1000, t);   // then 1 MB/s
    expect(m.left(30e6, 30_000)).toBe('about 30 s left');
  });
  it('holds a figure for 2 s so the line doesn\'t keep changing', () => {
    const m = makeRateMeter();
    m.add(0, 0); m.add(5e6, 5000);
    expect(m.left(60e6, 5000)).toBe('about 1 min left');
    m.add(15e6, 6000);                                    // much faster now
    expect(m.left(20e6, 6000)).toBe('about 1 min left');  // held
    expect(m.left(20e6, 7000)).not.toBe('about 1 min left');
  });
  it('starts again after a step back or a reset', () => {
    const m = makeRateMeter();
    m.add(0, 0); m.add(10e6, 10_000);
    m.add(5e6, 11_000);                                   // a part starts again
    expect(m.left(50e6, 11_000)).toBe('');
    const r = makeRateMeter();
    r.add(0, 0); r.add(10e6, 10_000);
    r.reset();
    expect(r.left(50e6, 10_000)).toBe('');
  });
});

describe('progressBytesText', () => {
  const MiB = 1024 ** 2, GiB = 1024 ** 3;
  it('round steps in the total\'s unit: 0.1 GB, 10 MB from 100 MB, else whole MB', () => {
    expect(progressBytesText(362.4 * MiB, 404.4 * MiB)).toBe('360 MB of 404 MB');
    expect(progressBytesText(0, 404.4 * MiB)).toBe('0 MB of 404 MB');
    expect(progressBytesText(1.24 * GiB, 3.8 * GiB)).toBe('1.2 GB of 3.8 GB');
    expect(progressBytesText(5 * GiB, 3.8 * GiB)).toBe('3.8 GB of 3.8 GB');
    expect(progressBytesText(300 * 1024, 900 * 1024)).toBe('300 KB of 900 KB');
    expect(progressBytesText(37.6 * MiB, 80 * MiB)).toBe('37 MB of 80 MB');     // under 100 MB: whole MB
  });
  it('never shows more than has moved; the end shows the total itself', () => {
    expect(progressBytesText(1.29 * GiB, 3.8 * GiB)).toBe('1.2 GB of 3.8 GB');  // not 1.3
    expect(progressBytesText(399.9 * MiB, 404.4 * MiB)).toBe('390 MB of 404 MB');
    expect(progressBytesText(404.4 * MiB, 404.4 * MiB)).toBe('404 MB of 404 MB');
    expect(progressBytesText(3.8 * GiB, 3.8 * GiB)).toBe('3.8 GB of 3.8 GB');
    expect(progressBytesText(0.3 * GiB, 3.8 * GiB)).toBe('0.3 GB of 3.8 GB');   // float edge: 0.3 / 0.1
  });
});

// Share-Snags-4 (22 Dec 2026): the pace of the words, with the defaults both pages use.
describe('makeSteadyProgress pace', () => {
  it('the amount moved changes every 4 s, the time left at most every 8 s', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
    try {
      const t0 = performance.now(), words = [], lefts = [];
      const steady = makeSteadyProgress(900e6, (_b, w) => {
        if (!w) return;
        const at = performance.now() - t0, left = steady.left();
        words.push(at);
        if (left && left !== lefts.at(-1)?.left) lefts.push({ at, left });
      });
      // Speeding up all the way, so the honest time left changes at every step of the words.
      for (let s = 0; s < 30; s += 0.5) { steady.set(s * s * 1e6); vi.advanceTimersByTime(500); }
      steady.stop();
      const gaps = (xs) => xs.slice(1).map((x, i) => x - xs[i]);
      expect(words.length).toBeGreaterThanOrEqual(7);
      expect(gaps(words).every((g) => g === 4000), String(words)).toBe(true);
      expect(lefts.length).toBeGreaterThanOrEqual(3);
      expect(gaps(lefts.map((x) => x.at)).every((g) => g === 8000), JSON.stringify(lefts)).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it('a step back changes the words at once, without moving the next step', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
    try {
      const t0 = performance.now(), seen = [];
      const steady = makeSteadyProgress(900e6, (b, w) => { if (w) seen.push([w, performance.now() - t0, b]); });
      steady.set(50e6); vi.advanceTimersByTime(2000);     // step at 0.5 s
      steady.set(10e6); vi.advanceTimersByTime(3000);     // a part starts again at 2 s
      steady.stop();
      expect(seen.map(([w, t]) => [w, t])).toEqual([['step', 500], ['now', 2100], ['step', 4500]]);
      expect(seen[1][2]).toBeLessThanOrEqual(10e6);
    } finally { vi.useRealTimers(); }
  });
});
