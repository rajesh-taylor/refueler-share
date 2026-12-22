// daily_totals.js — a few whole numbers for each finished day, kept for good
// (Navy-Office-Design-1 · 22 Dec 2026; plan: private strategy/docs/design/Navy-Office-Design-v1.md §3).
//
// Analytics Engine drops every day after three months. Each finished UTC day therefore gets one
// small record in STATUS_KV, `totals:d:2026-12-22`, with no expiry, written once and never
// rewritten. The same record sits in the key's metadata, so one list call reads up to 1,000 days.
//
// What a day holds, and nothing else: counts. Never an ID, an IP, a file name, a time of day, the
// size of one transfer or anything about a person. pack() is the only way in and lets nothing
// through but whole numbers.
//   v  1
//   p  upload passes      [Pro Bono, Citizen, API, our own tests]
//   u  uploads finished   [same]
//   s  downloads started  [same]
//   d  downloads finished [same]   last part sent: a close count, a retry counts twice
//   x  downloads that failed for the person
//   e  [requests the Worker failed (500 and above), all requests]
//   c  Citizens paying · m monthly income, £ · l live transfers · g GB held   (as at 04:15 the next
//      morning; null for days filled in later)
//   b  Bitcoin, £, last price of the day, or null
//
// The 04:15 UTC run of the hourly cron saves every day missing from the last 88, so the first run
// fills the past and a missed night repairs itself. If one question to Analytics Engine fails,
// nothing is written: a failed question must never be saved as a zero.
//
// `totals:early` holds passes per day from before the first saved one, pasted in once by hand
// (navy-office-counts/*.json) and checked on reading.

import { queryAE, bucketToUnix, whole } from './ae.js';
import { storedTier, CITIZEN, CITIZEN_GBP_PER_MONTH, TEST, TIERS } from './tiers.js';
import { buildStorageSummary } from './handlers/storage.js';
import { readHours, priceIn } from './btc_hours.js';
import { supabaseFetch } from './utils.js';

export const DAY = 86400;
export const DAY_PREFIX = 'totals:d:';
export const EARLY_KEY = 'totals:early';
export const LAST_OK_KEY = 'totals:last_ok';
export const FILL_DAYS = 88;           // Analytics Engine keeps three months
export const MAX_ROWS = 10_000;        // a full answer is a cut-off answer: treated as failed
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The four columns every count is split into. */
export const COLUMNS = ['free', 'citizen', 'api', 'test'];
const COLUMN = { [TIERS.FREE]: 0, [CITIZEN]: 1, [TIERS.CHARTERED]: 2, [TEST]: 3 };

// The browser reports that end a download. integrity_check_failed is sent twice by the page (the
// second carries the part number), so only the first is counted.
const FAILED = ['decrypt', 'integrity_check_failed', 'download_chunk_retry_exhausted', 'download_unhandled'];

// The requests people make to send and receive. One row each: a row with an error text is a second,
// more detailed row for the same request ('unhandled' is the one that has only that).
const REQUESTS = ['credential_issue', 'api_credential_issue', 'upload_initiate', 'upload_urls', 'upload_finalise',
  'auth', 'meta', 'download', 'delete_transfer', 'confirm_transfer', 'timestamp_submit', 'timestamp_seal', 'unhandled'];
const list = (names) => names.map((n) => `'${n}'`).join(', ');
export const REQUEST_ROWS =
  `blob1 IN (${list(REQUESTS)}) AND (blob3 = '' OR blob1 = 'unhandled') AND NOT (blob1 = 'api_credential_issue' AND blob2 = 'api')`;
export const FAILED_DOWNLOAD_ROWS =
  `blob1 = 'client_error' AND blob2 IN (${list(FAILED)}) AND NOT (blob2 = 'integrity_check_failed' AND blob4 != '')`;

export const dayName = (t) => new Date(t * 1000).toISOString().slice(0, 10);
export const dayStart = (name) => Date.parse(`${name}T00:00:00Z`) / 1000;
export const validDay = (name) => typeof name === 'string' && DAY_RE.test(name) && Number.isFinite(dayStart(name)) && dayName(dayStart(name)) === name;
export const blank = () => ({ p: [0, 0, 0, 0], u: [0, 0, 0, 0], s: [0, 0, 0, 0], d: [0, 0, 0, 0], x: 0, e: [0, 0] });

/** Any value → a record of whole numbers, or null when it isn't one. Used on writing and on reading. */
export function pack(r) {
  const int = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
  const row = (v, n) => (Array.isArray(v) && v.length === n && v.every((x) => int(x) !== null) ? [...v] : null);
  if (!r || typeof r !== 'object') return null;
  const out = { v: 1, p: row(r.p, 4), u: row(r.u, 4), s: row(r.s, 4), d: row(r.d, 4), x: int(r.x), e: row(r.e, 2) };
  if (Object.values(out).some((v) => v === null)) return null;
  for (const k of ['c', 'm', 'l', 'g', 'b']) out[k] = int(r[k]);
  return out;
}

/**
 * Counts per bucket from Analytics Engine: Map of bucket start (unix) → { p, u, s, d, x }, or null
 * if a question failed. step is 'HOUR' or 'DAY'; days is how far back. The first bucket is a part
 * bucket: callers drop what they don't want.
 */
export async function countBuckets(env, { days, step }) {
  const head = `SELECT toStartOfInterval(timestamp, INTERVAL '1' ${step}) AS t, blob1 AS e, blob2 AS k, SUM(_sample_interval) AS n FROM share_events`;
  const tail = `AND timestamp > NOW() - INTERVAL '${days}' DAY GROUP BY t, e, k ORDER BY t ASC LIMIT ${MAX_ROWS}`;
  const [done, other] = await Promise.all([
    queryAE(env, `${head} WHERE blob1 IN ('credential_issue', 'api_credential_issue', 'upload_finalise', 'download_tier', 'download_done') AND double2 = 200 ${tail}`, 'counts'),
    queryAE(env, `${head} WHERE (blob1 = 'admin.testcred.issued' OR (${FAILED_DOWNLOAD_ROWS})) ${tail}`, 'counts'),
  ]);
  if (!done || !other || done.length >= MAX_ROWS || other.length >= MAX_ROWS) return null;

  const out = new Map();
  const FIGURE = { credential_issue: 'p', api_credential_issue: 'p', upload_finalise: 'u', download_tier: 's', download_done: 'd' };
  for (const row of [...done, ...other]) {
    const t = bucketToUnix(row.t), n = whole(row.n);
    if (t === null || n === null) return null;                    // an answer we can't read is a failed answer
    if (!out.has(t)) out.set(t, blank());
    const b = out.get(t);
    if (row.e === 'admin.testcred.issued') { b.p[3] += n; continue; }
    if (row.e === 'client_error') { b.x += n; continue; }
    const col = COLUMN[storedTier(row.k)];
    if (col === undefined) continue;                              // 'timed', 'rate_limited' and other notes
    // The API issue handler writes the one row that counts; older second rows say 'free'.
    if ((row.e === 'api_credential_issue') !== (col === 2) && FIGURE[row.e] === 'p') continue;
    b[FIGURE[row.e]][col] += n;
  }
  return out;
}

/** Requests per day: Map of day start → [failed, all], or null. */
async function requestDays(env, days) {
  const rows = await queryAE(env,
    `SELECT toStartOfInterval(timestamp, INTERVAL '1' DAY) AS t, SUM(if(double2 >= 500, _sample_interval, 0)) AS bad, SUM(_sample_interval) AS n ` +
    `FROM share_events WHERE ${REQUEST_ROWS} AND timestamp > NOW() - INTERVAL '${days}' DAY GROUP BY t ORDER BY t ASC LIMIT ${MAX_ROWS}`, 'daily_totals');
  if (!rows || rows.length >= MAX_ROWS) return null;
  const out = new Map();
  for (const r of rows) {
    const t = bucketToUnix(r.t), bad = whole(r.bad), n = whole(r.n);
    if (t === null || bad === null || n === null) return null;
    out.set(t, [bad, n]);
  }
  return out;
}

/** The figures only the moment can tell. Each is null when it can't be read. */
async function liveFigures(env, now) {
  const out = { c: null, m: null, l: null, g: null };
  try {
    const res = await supabaseFetch(env, 'GET', '/rest/v1/subscribers?status=eq.active&tier=eq.citizen&select=tier');
    const rows = res.ok ? await res.json() : null;
    if (Array.isArray(rows)) { out.c = rows.length; out.m = rows.length * CITIZEN_GBP_PER_MONTH; }
  } catch { console.error('daily_totals: subscriber count failed'); }
  try {
    const live = Object.values((await buildStorageSummary(env, now)).live);
    const sum = (k) => live.reduce((a, x) => a + x[k], 0);
    out.l = sum('transfers');
    // With one or two live transfers a total would give away the size of one: left out.
    if (out.l === 0) out.g = 0;
    else if (out.l >= 3) out.g = Math.round(sum('bytes') / 1024 ** 3);
  } catch { console.error('daily_totals: storage count failed'); }
  return out;
}

/** Every saved day, oldest first: [{ day, ...record }]. Throws only if KV does. */
export async function readDays(env) {
  const out = [];
  let cursor;
  do {
    const page = await env.STATUS_KV.list({ prefix: DAY_PREFIX, cursor });
    for (const k of page.keys) {
      const day = k.name.slice(DAY_PREFIX.length);
      const rec = validDay(day) ? pack(k.metadata) : null;
      if (rec) out.push({ day, ...rec });
    }
    cursor = page.list_complete === false ? page.cursor : undefined;
  } while (cursor);
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

/** Passes per day from before `before` (a day name): [{ day, p }], oldest first. A bad entry gives []. */
export async function readEarly(env, before) {
  let j;
  try { j = await env.STATUS_KV.get(EARLY_KEY, { type: 'json' }); } catch { return []; }
  if (!Array.isArray(j?.days) || j.days.length > 400) return [];
  const seen = new Map();
  for (const d of j.days) {
    const n = [d?.free ?? 0, d?.paid ?? 0, d?.api ?? 0];
    if (validDay(d?.day) && (!before || d.day < before) && n.every((x) => Number.isSafeInteger(x) && x >= 0)) seen.set(d.day, [...n, 0]);
  }
  return [...seen].sort(([a], [b]) => a.localeCompare(b)).map(([day, p]) => ({ day, p }));
}

/** The nightly run. → { saved, missing, ok }. Throws only if KV does. */
export async function saveDailyTotals(env, now = Math.floor(Date.now() / 1000)) {
  const today = Math.floor(now / DAY) * DAY;
  const wanted = Array.from({ length: FILL_DAYS }, (_, i) => today - (FILL_DAYS - i) * DAY);
  // Names, not records: a day whose record can't be read is still never written over.
  const have = new Set();
  let cursor;
  do {
    const page = await env.STATUS_KV.list({ prefix: DAY_PREFIX, cursor });
    for (const k of page.keys) have.add(k.name.slice(DAY_PREFIX.length));
    cursor = page.list_complete === false ? page.cursor : undefined;
  } while (cursor);
  const missing = wanted.filter((t) => !have.has(dayName(t)));

  if (missing.length) {
    const [counts, requests] = await Promise.all([
      countBuckets(env, { days: FILL_DAYS + 1, step: 'DAY' }), requestDays(env, FILL_DAYS + 1),
    ]);
    // No requests at all in three months is a broken question, not a quiet quarter.
    if (!counts || !requests?.size) {
      console.error(`daily_totals: counts unavailable, ${missing.length} day(s) not saved`);
      return { saved: 0, missing: missing.length, ok: false };
    }
    const yesterday = today - DAY;
    const live = missing.includes(yesterday) ? await liveFigures(env, now) : {};
    const hours = await readHours(env);
    for (const t of missing) {
      const rec = pack({
        ...(counts.get(t) ?? blank()), e: requests.get(t) ?? [0, 0], b: priceIn(hours, t, t + DAY),
        ...(t === yesterday ? live : {}),
      });
      if (!rec) throw new Error('daily_totals: a record was refused');
      await env.STATUS_KV.put(DAY_PREFIX + dayName(t), JSON.stringify(rec), { metadata: rec });
    }
  }
  await env.STATUS_KV.put(LAST_OK_KEY, String(now));
  return { saved: missing.length, missing: 0, ok: true };
}
