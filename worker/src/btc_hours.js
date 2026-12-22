// btc_hours.js — the Bitcoin price, one number an hour (Navy-Office-Design-1 · 22 Dec 2026).
//
// Source: mempool.space, chosen by Rajesh on 22 Dec 2026 after its terms were read in full
// (private strategy/docs/design/Navy-Office-Design-v1.md §2). For display, and for the API's daily
// reference rate (handlers/btc_rate.js). Nothing breaks without it.
//
// The :15 cron asks for the price now and keeps whole pounds, one per hour, for 90 days in one
// STATUS_KV record, `btc:gbp:hours`:
//   { v: 1, first: <hour number of p[0]>, full: <history read>, p: [35560, null, 0, …] }
//   a number = the price that hour · null = not asked yet · 0 = asked, they have none
// First run: one request for the whole GBP history, the last 90 days kept. After that a missing
// hour is asked for by its own time, three at most per run. A 429 or 403 stops every request for
// 24 hours (`btc:gbp:pause`). Pages read KV only and never cause a request.
//
// What they receive: a plain GET with User-Agent price-display/1.0, on the clock. What we take: one
// field, GBP, and only a number from 1,000 to 10,000,000. The rest of the answer is ignored.

const SITE  = 'https://mempool.space/api/v1';
export const HOURS_KEY = 'btc:gbp:hours';
export const PAUSE_KEY = 'btc:gbp:pause';
export const KEEP_HOURS = 90 * 24;
export const FILL_PER_RUN = 3;
export const PRICE_SOURCE = 'mempool.space';

const HOUR = 3600;
const PAUSE_SECONDS   = 24 * HOUR;
const TIMEOUT_MS      = 10_000;
const MAX_ONE_BYTES   = 4 * 1024;
const MAX_ALL_BYTES   = 8 * 1024 * 1024;
const PRICE_FLOOR     = 1_000;
const PRICE_CEIL      = 10_000_000;

const hourOf = (t) => Math.floor(t / HOUR);

/** The only way a price gets in: a finite number inside the bounds, rounded to whole pounds. */
export function cleanPrice(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= PRICE_FLOOR && v <= PRICE_CEIL ? Math.round(v) : null;
}

/** The stored record, checked on reading (KV is not trusted), or null. */
export async function readHours(env) {
  let r;
  try { r = await env.STATUS_KV.get(HOURS_KEY, { type: 'json' }); } catch { return null; }
  if (!r || r.v !== 1 || !Number.isSafeInteger(r.first) || r.first < 0 || !Array.isArray(r.p) || r.p.length > KEEP_HOURS + 24) return null;
  return { first: r.first, full: r.full === true, p: r.p.map((x) => (x === 0 ? 0 : cleanPrice(x))) };
}

/** The last price in [from, to) unix seconds, or null. */
export function priceIn(rec, from, to) {
  if (!rec) return null;
  for (let h = Math.min(hourOf(to - 1), rec.first + rec.p.length - 1); h >= hourOf(from) && h >= rec.first; h--) {
    const v = rec.p[h - rec.first];
    if (v) return v;
  }
  return null;
}

/** The newest price: { price, t } (t = start of its hour) no older than maxHours, or null. */
export function latestPrice(rec, now, maxHours = 3) {
  if (!rec) return null;
  for (let i = rec.p.length - 1; i >= 0; i--) {
    if (!rec.p[i]) continue;
    const h = rec.first + i;
    return hourOf(now) - h <= maxHours && h <= hourOf(now) ? { price: rec.p[i], t: h * HOUR } : null;
  }
  return null;
}

// One GET. → { data } | { stop: true } (429 or 403) | {} (anything else that isn't a good answer).
async function ask(path, maxBytes) {
  try {
    const res = await fetch(`${SITE}${path}`, {
      headers:  { 'Accept': 'application/json', 'User-Agent': 'price-display/1.0' },
      redirect: 'manual',
      signal:   AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status !== 200) {
      await res.body?.cancel().catch(() => {});
      console.error(`btc_hours: price source answered ${res.status}`);
      return res.status === 429 || res.status === 403 ? { stop: true } : {};
    }
    const text = await readLimited(res, maxBytes);
    return text === null ? {} : { data: JSON.parse(text) };
  } catch (e) {
    console.error('btc_hours: request failed:', e?.name ?? 'error');
    return {};
  }
}

// The body as text, or null (and the rest never read) once it passes maxBytes.
async function readLimited(res, maxBytes) {
  if (!res.body) return null;
  const reader = res.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      console.error('btc_hours: answer too large, ignored');
      return null;
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.byteLength; }
  return new TextDecoder().decode(all);
}

/** The hourly run. Never throws. → { asked, stored } for tests and the log. */
export async function refreshHours(env, now = Math.floor(Date.now() / 1000)) {
  const out = { asked: 0, stored: 0 };
  try {
    const until = Number(await env.STATUS_KV.get(PAUSE_KEY));
    if (Number.isFinite(until) && until > now) return { ...out, paused: true };

    const H = hourOf(now);
    const oldest = H - KEEP_HOURS + 1;
    const saved = await readHours(env);
    const hours = new Map();                       // hour → price, or 0 (asked, none)
    saved?.p.forEach((v, i) => { const h = saved.first + i; if (v !== null && h >= oldest && h <= H) hours.set(h, v); });
    let full = saved?.full === true;
    let stop = false, changed = false;
    const get = async (path, max) => {
      out.asked++;
      const r = await ask(path, max);
      if (r.stop) stop = true;
      return r.data;
    };
    const put = (h, v) => { hours.set(h, v); changed = true; if (v) out.stored++; };

    // 1. The price now. An answer whose own clock is over two hours off is old: ignored.
    const cur = await get('/prices', MAX_ONE_BYTES);
    const price = Math.abs(now - Number(cur?.time)) <= 2 * HOUR ? cleanPrice(cur.GBP) : null;
    if (price) put(H, price);

    // 2. First run: the history, once.
    if (!full && !stop) {
      const list = (await get('/historical-price?currency=GBP', MAX_ALL_BYTES))?.prices;
      if (Array.isArray(list)) {
        for (const x of list) {
          const h = Number.isFinite(x?.time) ? hourOf(x.time) : -1;
          const v = cleanPrice(x?.GBP);
          if (v && h >= oldest && h <= H && !hours.get(h)) put(h, v);
        }
        full = true;
      }
    }

    // 3. Hours still missing, newest first, three at most.
    if (full) {
      let left = FILL_PER_RUN;
      const from = Math.max(oldest, hours.size ? Math.min(...hours.keys()) : H);
      for (let h = H - 1; h >= from && left > 0 && !stop; h--) {
        if (hours.has(h)) continue;
        left--;
        const data = await get(`/historical-price?currency=GBP&timestamp=${h * HOUR + HOUR - 1}`, MAX_ONE_BYTES);
        if (!Array.isArray(data?.prices)) continue;          // no good answer: ask again next time
        const x = data.prices[0];
        put(h, hourOf(x?.time ?? -1) === h ? cleanPrice(x?.GBP) ?? 0 : 0);
      }
    }

    if (stop) await env.STATUS_KV.put(PAUSE_KEY, String(now + PAUSE_SECONDS), { expirationTtl: PAUSE_SECONDS });
    if (hours.size && (changed || full !== (saved?.full === true))) {
      const first = Math.min(...hours.keys());
      const last  = Math.max(...hours.keys());
      const p = Array.from({ length: last - first + 1 }, (_, i) => hours.get(first + i) ?? null);
      await env.STATUS_KV.put(HOURS_KEY, JSON.stringify({ v: 1, first, full, p }));
    }
  } catch (e) {
    console.error('btc_hours: run failed:', e?.name ?? 'error');
  }
  return out;
}
