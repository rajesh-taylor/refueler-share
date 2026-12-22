// growth.js — GET /admin/growth?range=24h|7d|30d|90d|all (Navy-Office-Design-1 · 22 Dec 2026)
//
// Everything the Growth page draws, in one answer: counts per step, the totals from before the
// window (so a running total never falls), the Bitcoin price per step, flags and releases.
// Reads our own KV and Analytics Engine only; it never asks anyone else for the price.
//
// Saved days (daily_totals.js) come first; Analytics Engine fills today and any day not saved yet,
// so no day is counted twice. When it doesn't answer, saved days still show and ae_available says so.
//
// rows: { t, p, u, s, d, x, btc } — p u s d are [Pro Bono, Citizen, API, own tests], or null when
// that step isn't known. Daily rows add e, c, m, l, g (null until saved). See daily_totals.js.

import { requireAdmin, json, err } from '../utils.js';
import { readDays, readEarly, countBuckets, blank, dayName, dayStart, DAY, FILL_DAYS } from '../daily_totals.js';
import { readHours, priceIn, latestPrice, PRICE_SOURCE } from '../btc_hours.js';
import { listReleases } from '../release_marks.js';
import { readEvents } from './news_events.js';

const HOUR = 3600;
const RANGES = {
  '24h': { step: HOUR,     n: 24, back: 2 },
  '7d':  { step: 4 * HOUR, n: 42, back: 8 },
  '30d': { step: DAY,      n: 30 },
  '90d': { step: DAY,      n: 90 },
  'all': { step: DAY,      n: 30 },   // at least; from the first day we know
};

const add = (into, from) => {
  for (const k of ['p', 'u', 's', 'd']) from[k]?.forEach((v, i) => { into[k][i] += v; });
  into.x += from.x ?? 0;
  return into;
};

export async function handleGrowth(request, env) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;
  const range = new URL(request.url).searchParams.get('range') ?? '30d';
  if (!Object.hasOwn(RANGES, range)) return err(400, 'range must be 24h, 7d, 30d, 90d or all');
  try {
    return json(await buildGrowth(env, range, Math.floor(Date.now() / 1000)));
  } catch (e) {
    console.error('growth: failed:', e?.name ?? 'error');
    return err(502, 'Growth figures unavailable');
  }
}

export async function buildGrowth(env, range, now) {
  const { step, n, back } = RANGES[range];
  const today = Math.floor(now / DAY) * DAY;
  const [saved, live, fine, hours, releases, events] = await Promise.all([
    readDays(env),
    countBuckets(env, { days: FILL_DAYS + 1, step: 'DAY' }),
    back ? countBuckets(env, { days: back, step: 'HOUR' }) : null,
    readHours(env),
    listReleases(env),
    readEvents(env).catch(() => []),
  ]);

  // Every day we know: early passes, then what Analytics Engine still has, then saved days on top.
  const days = new Map();
  for (const e of await readEarly(env, saved[0]?.day)) days.set(dayStart(e.day), { p: e.p });
  const reach = today - FILL_DAYS * DAY;                       // older buckets are part days
  if (live) for (const [t, r] of live) if (t >= reach && t <= today) days.set(t, r);
  for (const s of saved) days.set(dayStart(s.day), s);
  const known = [...days.keys()].sort((a, b) => a - b);

  let rows, ok = true;
  if (step === DAY) {
    const from = range === 'all' && known.length ? Math.min(known[0], today - 29 * DAY) : today - (n - 1) * DAY;
    rows = [];
    for (let t = from; t <= today; t += DAY) {
      // Within reach and answered, but no row: a day with nothing in it, not an unknown day.
      const r = days.get(t) ?? (live && t >= reach ? blank() : {});
      rows.push({ t, p: r.p ?? null, u: r.u ?? null, s: r.s ?? null, d: r.d ?? null, x: r.x ?? null,
        e: r.v ? r.e : null, c: r.c ?? null, m: r.m ?? null, l: r.l ?? null, g: r.g ?? null,
        btc: priceIn(hours, t, t + DAY) ?? r.b ?? null });
    }
  } else {
    ok = fine !== null;
    const last = Math.floor(now / step) * step, first = last - (n - 1) * step;
    rows = ok ? Array.from({ length: n }, (_, i) => ({ t: first + i * step, ...blank(), btc: priceIn(hours, first + i * step, first + (i + 1) * step) })) : [];
    for (const r of rows) delete r.e;
    if (ok) for (const [t, r] of fine) if (t >= first && t < last + step) add(rows[Math.floor((t - first) / step)], r);
  }

  // What came before the window. For hours it is everything less the window itself.
  const total = [0, 0, 0], shown = [0, 0, 0];
  for (const t of known) if (step !== DAY || t < rows[0].t) days.get(t).p?.slice(0, 3).forEach((v, i) => { total[i] += v; });
  if (step !== DAY) for (const r of rows) r.p.slice(0, 3).forEach((v, i) => { shown[i] += v; });
  const base = total.map((v, i) => Math.max(0, v - shown[i]));

  return {
    generated_at: now, range, step,
    ae_available: live !== null && ok,
    saved_days: saved.length,
    first_day: known.length ? dayName(known[0]) : null,
    base, rows,
    price: { source: PRICE_SOURCE, now: latestPrice(hours, now) },
    flags: events.filter((e) => e?.label || e?.note).sort((a, b) => String(a.date).localeCompare(String(b.date))),
    releases,
  };
}
