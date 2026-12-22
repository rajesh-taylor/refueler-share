// admin_health.js — GET /admin/health (Navy-Office-Design-1 · 22 Dec 2026)
//
// What the Health page and one Overview card show, in one answer from Analytics Engine: how fast
// downloads start, how many requests the Worker failed, and what went wrong by kind over 7 days.
// Counts only: no addresses, transfer IDs or messages (the last day's lines are in
// /admin/client-errors-log). A part whose question failed is null, never a zero.

import { requireAdmin, json } from '../utils.js';
import { queryAE, bucketToUnix, whole } from '../ae.js';
import { REQUEST_ROWS } from '../daily_totals.js';

export const HEALTH_STEP = 4 * 3600;
const N = 'SUM(_sample_interval)';
const P = (q) => `quantileExactWeighted(${q})(double1, _sample_interval)`;
const since = (days) => `timestamp > NOW() - INTERVAL '${days}' DAY`;
const FIRST_BYTE = "blob1 = 'download' AND double2 = 200";
const ms = (v) => (Number.isFinite(Number(v)) && v !== null ? Math.round(Number(v)) : null);

export async function handleAdminHealth(request, env) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;
  return json(await buildHealth(env, Math.floor(Date.now() / 1000)));
}

export async function buildHealth(env, now) {
  const q = (sql) => queryAE(env, sql, 'admin_health');
  const [series, day, requests, passes, browser, server] = await Promise.all([
    q(`SELECT toStartOfInterval(timestamp, INTERVAL '4' HOUR) AS t, ${P(0.95)} AS slow, ${N} AS n FROM share_events WHERE ${FIRST_BYTE} AND ${since(7)} GROUP BY t ORDER BY t ASC`),
    q(`SELECT ${P(0.5)} AS typical, ${P(0.95)} AS slow, ${N} AS n FROM share_events WHERE ${FIRST_BYTE} AND ${since(1)}`),
    q(`SELECT SUM(if(double2 >= 500, _sample_interval, 0)) AS bad, ${N} AS n FROM share_events WHERE ${REQUEST_ROWS} AND ${since(1)}`),
    q(`SELECT blob3 AS k, ${N} AS n FROM share_events WHERE blob1 = 'upload_initiate' AND blob3 IN ('credential_double_spend', 'credential_invalid') AND ${since(7)} GROUP BY k`),
    q(`SELECT blob2 AS k, ${N} AS n FROM share_events WHERE blob1 = 'client_error' AND ${since(7)} GROUP BY k ORDER BY n DESC LIMIT 200`),
    // One row per request (a row with an error text is a second row for the same one).
    q(`SELECT blob1 AS e, double2 AS s, ${N} AS n FROM share_events WHERE ((${REQUEST_ROWS}) OR (blob1 LIKE 'admin%' AND blob3 = '')) AND double2 >= 400 AND double2 < 600 AND ${since(7)} GROUP BY e, s ORDER BY n DESC LIMIT 200`),
  ]);

  const last = Math.floor(now / HEALTH_STEP) * HEALTH_STEP;
  const at = new Map((series ?? []).map((r) => [bucketToUnix(r.t), r]));
  const count = (rows, k) => whole(rows.find((r) => r.k === k)?.n ?? 0) ?? 0;
  const none = (r) => !r || !whole(r.n);                      // nothing downloaded: no speed to give
  return {
    generated_at: now,
    ae_available: [series, day, requests, passes, browser, server].every((x) => x !== null),
    step: HEALTH_STEP,
    first_byte: series && Array.from({ length: 42 }, (_, i) => {
      const t = last - (41 - i) * HEALTH_STEP, r = at.get(t);
      return { t, slow: none(r) ? null : ms(r.slow), n: whole(r?.n) ?? 0 };
    }),
    day: day && (none(day[0]) ? { typical: null, slow: null, n: 0 } : { typical: ms(day[0].typical), slow: ms(day[0].slow), n: whole(day[0].n) }),
    requests: requests && { failed: whole(requests[0]?.bad) ?? 0, total: whole(requests[0]?.n) ?? 0 },
    passes: passes && { reused: count(passes, 'credential_double_spend'), bad_signature: count(passes, 'credential_invalid') },
    browser: browser && browser.map((r) => ({ context: String(r.k ?? ''), n: whole(r.n) ?? 0 })),
    server: server && server.map((r) => ({ endpoint: String(r.e ?? ''), status: whole(r.s) ?? 0, n: whole(r.n) ?? 0 })),
  };
}
