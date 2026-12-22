// ae.js — one way to ask Analytics Engine a question (Navy-Office-Design-1 · 22 Dec 2026).
//
// queryAE → rows, or null when the question could not be answered (no token, not 200, not JSON).
// Callers must treat null as "not known", never as zero.
// Counts use SUM(_sample_interval), Cloudflare's documented form: equal to count() while nothing
// is sampled, still right if sampling ever starts.

export async function queryAE(env, sql, label = 'ae') {
  if (!env.CF_ACCOUNT_ID || !env.CF_AE_TOKEN) return null;
  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/analytics_engine/sql`,
      {
        method:  'POST',
        headers: { 'Authorization': `Bearer ${env.CF_AE_TOKEN}`, 'Content-Type': 'text/plain' },
        body:    sql,
        signal:  AbortSignal.timeout(20_000),
      },
    );
    if (!res.ok) {
      console.error(`${label}: Analytics Engine answered ${res.status}`);
      return null;
    }
    const body = await res.json();
    return Array.isArray(body?.data) ? body.data : null;
  } catch (e) {
    console.error(`${label}: Analytics Engine query failed:`, e?.name ?? 'error');
    return null;
  }
}

/** A bucket start as Analytics Engine writes it ('2026-12-22 00:00:00', UTC) → unix seconds, or null. */
export function bucketToUnix(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(' ', 'T');
  const ms = Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

/** A count: a whole number of 0 or more, or null. Analytics Engine may send numbers as text. */
export function whole(v) {
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  if (typeof v === 'string' && !/^\d+(\.\d+)?$/.test(v)) return null;
  const n = Math.round(Number(v));
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}
