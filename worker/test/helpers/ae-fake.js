// ae-fake.js — a made-up Analytics Engine for the Navy Office tests. Answers each question by what
// it asks for; `down` makes chosen questions fail. Rows: { t: unix, e, k, n } and so on.

export const stamp = (t) => new Date(t * 1000).toISOString().slice(0, 19).replace('T', ' ');

export function makeAE() {
  const ae = { calls: [], down: new Set(), done: [], other: [], requests: [], hourly: null, health: {} };
  const reply = (data) => new Response(JSON.stringify({ meta: [], data, rows: data.length }), { status: 200 });
  const rows = (list) => list.map(({ t, ...r }) => ({ t: stamp(t), ...r }));
  ae.kindOf = (sql) => sql.includes('AS slow') ? (sql.includes('AS typical') ? 'day' : 'series')
    : sql.includes('credential_double_spend') ? 'passes'
    : sql.includes('double2 >= 400') ? 'server'
    : sql.includes('AS bad') ? (sql.includes('GROUP BY') ? 'requests' : 'requests24')
    : sql.includes("'admin.testcred.issued'") ? 'other'
    : sql.includes("'upload_finalise', 'download_tier'") ? 'done' : 'browser';
  ae.fetch = async (url, opts) => {
    if (!String(url).endsWith('/analytics_engine/sql')) return null;
    const sql = opts.body, kind = ae.kindOf(sql);
    ae.calls.push({ kind, sql, auth: opts.headers.Authorization });
    if (ae.down.has(kind)) return new Response('no', { status: 500 });
    const hour = sql.includes("INTERVAL '1' HOUR");
    if (kind === 'done') return reply(rows(hour ? ae.hourly ?? [] : ae.done));
    if (kind === 'other') return reply(rows(hour ? [] : ae.other));
    if (kind === 'requests') return reply(rows(ae.requests));
    const h = ae.health[kind] ?? [];
    return reply(kind === 'series' ? rows(h) : h);
  };
  return ae;
}
