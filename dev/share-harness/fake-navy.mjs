// fake-navy.mjs — made-up figures for Navy Office, in the Worker's shapes (Navy-Office-Design-1 · 22 Dec 2026).
// Used by fake-worker.mjs for GET /admin/growth, /admin/health, /admin/storage, /admin/metrics,
// /admin/api-stats, /admin/client-errors-log, /admin/ae-metrics and /admin/news-events. Nothing here is real.
//
//   /_navy?fail=/admin/health,/admin/storage     those routes answer 502
//   /_navy?missing=/admin/growth                 an older Worker: 404
//   /_navy?quiet=1                               nothing yet: every figure is nought
//   /_navy?saved=120                             days saved (over 90 brings the "All" range)
//   /_navy                                       back to normal

const DAY = 86400, HOUR = 3600;
let ctl = {};
const first = () => ({ quiet: false, saved: 41, fail: [], missing: [] });
ctl = first();
let flags = [
  { id: 'f1', date: '', back: 26, label: 'A made-up article', note: '', created_at: 1 },
  { id: 'f2', date: '', back: 19, label: 'A made-up milestone', note: 'With a note that runs on to a second line', created_at: 2 },
  { id: 'f3', date: '', back: 4, label: 'Counts corrected', note: '', created_at: 3, probono_count: 12 },
];
const original = structuredClone(flags);
const name = (t) => new Date(t * 1000).toISOString().slice(0, 10);
const wave = (i, a, b) => Math.max(0, Math.round(a + b * Math.sin(i * 1.7) + b * 0.6 * Math.cos(i * 0.61)));   // the same every run

function row(i, scale, t, btc) {                                    // i counts back from now
  const q = ctl.quiet ? 0 : 1, free = q * wave(i, 7 * scale, 5 * scale), cit = q * wave(i + 5, 2.2 * scale, 1.8 * scale), api = q * wave(i + 9, 1.1 * scale, 1.1 * scale), own = q * (i % 6 === 0 ? 1 : 0);
  const p = [free, cit, api, own], u = [Math.round(free * 0.8), cit, api, own], s = u.map((v) => Math.round(v * 1.1)), d = u.map((v) => Math.round(v * 0.9));
  return { t, p, u, s, d, x: q * (i % 9 === 0 ? 1 : 0), btc };
}
const price = (t) => Math.round(35_600 + 9_000 * Math.max(0, 1 - (ctl.now - t) / (90 * DAY)) * Math.sin((ctl.now - t) / (11 * DAY)) + (ctl.now - t) / (90 * DAY) * 27_000 + 300 * Math.sin(t / 9_000));

function growth(range, now) {
  ctl.now = now;
  const step = { '24h': HOUR, '7d': 4 * HOUR }[range] ?? DAY, saved = ctl.quiet ? 0 : ctl.saved;
  const n = { '24h': 24, '7d': 42, '30d': 30, '90d': 90 }[range] ?? Math.max(30, saved + 1), last = Math.floor(now / step) * step;
  const rows = Array.from({ length: n }, (_, k) => {
    const i = n - 1 - k, t = last - i * step, r = row(i, step / DAY, t, ctl.quiet ? null : price(t));
    if (step !== DAY) return r;
    const known = i >= 1 && i <= saved;
    if (i > saved && !ctl.quiet) Object.assign(r, { p: [0, 0, 0, 0], u: [0, 0, 0, 0], s: [0, 0, 0, 0], d: [0, 0, 0, 0], x: 0 });
    return { ...r, e: known ? [wave(i, 4, 3), 1500 + wave(i, 400, 300)] : null, c: known ? 14 - Math.floor(i / 14) : null, m: known ? 24 * (14 - Math.floor(i / 14)) : null, l: known ? 20 + wave(i, 6, 4) : null, g: known ? 38 + wave(i, 8, 6) : null };
  });
  const flagged = flags.map(({ back, ...f }) => ({ ...f, date: f.date || name(now - back * DAY) }));
  return { generated_at: now, range, step, ae_available: true, saved_days: saved, first_day: name(now - saved * DAY), base: ctl.quiet ? [0, 0, 0] : [112, 9, 6], rows,
    price: { source: 'mempool.space', now: ctl.quiet ? null : { price: price(last), t: Math.floor(now / HOUR) * HOUR } },
    flags: ctl.quiet ? [] : flagged.sort((a, b) => a.date.localeCompare(b.date)), releases: ctl.quiet ? [] : [2, 5, 5.1, 9, 14, 21, 33].map((d, i) => ({ version: `app-0123456${i}ab`, t: Math.round(now - d * DAY) })).reverse() };
}
function health(now) {
  const step = 4 * HOUR, last = Math.floor(now / step) * step, q = ctl.quiet;
  return { generated_at: now, ae_available: true, step, first_byte: Array.from({ length: 42 }, (_, k) => { const n = q || k % 11 === 3 ? 0 : 20 + wave(k, 30, 25); return { t: last - (41 - k) * step, slow: n ? 380 + wave(k, 120, 110) : null, n }; }),
    day: q ? { typical: null, slow: null, n: 0 } : { typical: 148, slow: 412, n: 640 }, requests: q ? { failed: 0, total: 0 } : { failed: 7, total: 1812 }, passes: { reused: 0, bad_signature: 0 },
    browser: q ? [] : [{ context: 'link_incomplete', n: 21 }, { context: 'direct_put_err', n: 14 }, { context: 'upload_stopped:network', n: 3 }, { context: 'initiate', n: 1 }, { context: 'decrypt', n: 1 }],
    server: q ? [] : [{ endpoint: 'meta', status: 410, n: 31 }, { endpoint: 'auth', status: 401, n: 6 }, { endpoint: 'upload_finalise', status: 502, n: 2 }, { endpoint: 'admin_growth', status: 401, n: 1 }] };
}
const held = (transfers, gb) => ({ transfers, bytes: Math.round(gb * 1e9) });
function storage(now) {
  if (ctl.quiet) return { as_of_day: name(now), total_bytes: 0, budget_gib: 500, budget_band_pct: 0, live: {}, soak: held(0, 0), uploading: held(0, 0), expired: held(0, 0), deleted: held(0, 0), unattached: held(0, 0), unreadable: held(0, 0) };
  return { as_of_day: name(now), total_bytes: 47.3e9, budget_gib: 500, budget_band_pct: 5, live: { free: held(17, 9.4), citizen: held(7, 21.8), api: held(2, 14.3) }, soak: held(0, 0), uploading: held(1, 0.6), expired: held(4, 1.2), deleted: held(0, 0), unattached: held(0, 0), unreadable: held(0, 0) };
}

/** → [status, body] when this is one of ours, or null. */
export async function navy(method, path, params, body) {
  const now = Math.floor(Date.now() / 1000), get = method === 'GET';
  if (path === '/_navy') { ctl = first(); flags = structuredClone(original); for (const k of ['fail', 'missing']) ctl[k] = (params.get(k) ?? '').split(',').filter(Boolean); ctl.quiet = params.get('quiet') === '1'; if (params.has('saved')) ctl.saved = +params.get('saved'); return [200, ctl]; }
  if (ctl.missing.includes(path)) return [404, { error: 'Not found' }];
  if (ctl.fail.includes(path)) return [502, { error: 'made to fail' }];
  if (get && path === '/admin/growth') { const r = params.get('range') ?? '30d'; return ['24h', '7d', '30d', '90d', 'all'].includes(r) ? [200, growth(r, now)] : [400, { error: 'range' }]; }
  if (get && path === '/admin/health') return [200, health(now)];
  if (get && path === '/admin/storage') return [200, storage(now)];
  if (get && path === '/admin/metrics') return [200, { paid_total: ctl.quiet ? 0 : 14, mrr_gbp: ctl.quiet ? 0 : 336 }];
  if (get && path === '/admin/api-stats') return [200, { active_keys: { provisioned: 3, active: 2, by_plan: {}, kv_available: true }, requests_30d: { ae_available: true, total: 9240, billable: 610, pro_bono: 8630 }, api_attach: { ae_available: true, api_transfers: 31, total_transfers: 402, rate: 0.077 } }];
  if (get && path === '/admin/client-errors-log') return [200, { total: 2, max_entries: 500, oldest_ts: now - 9000, entries: [{ ts: now - 700, status: 502, endpoint: 'upload_finalise', msg: 'R2 timeout <b>not markup</b>' }, { ts: now - 9000, status: 410, endpoint: 'meta', msg: '' }] }];
  if (get && path === '/admin/ae-metrics') return [200, { client_errors_detail: [{ ts: new Date((now - 4000) * 1000).toISOString(), context: 'decrypt', message: 'OperationError', detail: 'chunk:12' }] }];
  const id = /^\/admin\/news-events(?:\/([\w-]+))?$/.exec(path);
  if (!id) return null;
  const f = flags.find((x) => x.id === id[1]), good = body && /^\d{4}-\d{2}-\d{2}$/.test(body.date ?? '') && (body.label || body.note);
  if (method === 'POST') { if (!good) return [400, { error: 'date' }]; const one = { id: `n${Date.now()}`, created_at: now, ...body }; flags.push(one); return [201, { event: one }]; }
  if (!f) return [404, { error: 'not found' }];
  if (method === 'DELETE') { flags = flags.filter((x) => x !== f); return [200, { ok: true }]; }
  if (method === 'PUT') { if (!good) return [400, { error: 'date' }]; const { id: _i, created_at: _c, ...rest } = body; Object.assign(f, rest); return [200, { event: f }]; }
  return null;
}
