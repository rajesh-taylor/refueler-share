// pages.js — Overview, Health, Storage, Status and Sandbox (Navy-Office-Design-1 · 22 Dec 2026).

import { h, h2, fine, fig, field, btn, link, seg, table, card, say, num, plural, london, copyText, nowS } from './dom.js';
import { call, slot, forget, why } from './data.js';
import { spark, timeLine, bars } from './charts.js';
import { path, running, sum } from './growth-view.js';
import { browserCode, workerCode } from './codes.js';

const DAYS30 = path('30d');
const GB = (bytes) => bytes / 1e9;
export const gbText = (bytes) => { const g = GB(bytes ?? 0); return `${g === 0 ? '0' : g < 0.1 ? 'under 0.1' : g >= 100 ? num(g) : g.toFixed(1)} GB`; };
// R2 Standard: the first 10 GB are free, then $0.015 a GB a month (Oct 2026). Cloudflare bills in dollars.
const storageCost = (bytes) => `$${(Math.max(0, GB(bytes) - 10) * 0.015).toFixed(2)}`;
const pct = (v) => `${(v * 100).toFixed(v > 0 && v < 0.001 ? 2 : 1)}%`;
const TIER = { free: 'Pro Bono', citizen: 'Citizen', api: 'API' };

// ── Overview ────────────────────────────────────────────────────────────────
/** Compared with the first day we know in the last thirty. */
function change(rows, k, word = 'days') {
  const known = rows.filter((r) => Number.isFinite(r[k]));
  if (known.length < 2) return null;
  const by = known.at(-1)[k] - known[0][k], n = Math.round((known.at(-1).t - known[0].t) / 86400);
  return by === 0 ? `Same as ${n} ${word} ago` : `${num(Math.abs(by))} ${by > 0 ? 'more' : 'fewer'} than ${n} ${word} ago`;
}
/** Where the middle eight days in ten sit. Needs a week of saved days. */
export function usualRange(rows) {
  const v = rows.filter((r) => r.e?.[1] > 0).map((r) => r.e[0] / r.e[1]).sort((a, b) => a - b);
  if (v.length < 7) return null;
  const at = (q) => v[Math.round((v.length - 1) * q)];
  return [at(0.1), at(0.9)];
}
export function overviewPage() {
  const one = (name, paths, draw) => slot(paths, (...d) => draw(name, ...d), { cls: 'card one', optional: paths.slice(1), name });
  const with30 = (f, vals) => { if (vals.filter(Number.isFinite).length > 1) f.append(spark(vals)); return f; };
  const need = slot(['/admin/reports/register'], (d) => {
    const open = (d.rows ?? []).filter((r) => r.decision === 'open');
    if (!open.length) return null;
    const c = open.at(-1);
    return h('div', { class: 'need' }, h('span', {}, open.length === 1 ? `One case needs you: ${c.case_ref}, received ${london('day', c.received_at)}.` : `${open.length} cases need you. The oldest is ${c.case_ref}, received ${london('day', c.received_at)}.`), h('a', { class: 'link', href: '#cases' }, 'Open Cases'));
  });
  const cards = h('div', { class: 'cards three' },
    one('Upload passes, 30 days', [DAYS30], (name, g) => { const r = running(g), t = r.map((x) => sum(x.run) - sum(g.base)); return with30(fig(name, num(t.at(-1)), 'Pro Bono, Citizen and API'), t); }),
    one('Citizens paying', ['/admin/metrics', DAYS30], (name, m, g) => with30(fig(name, num(m.paid_total ?? 0), g && change([...g.rows, { t: nowS(), c: m.paid_total ?? 0 }], 'c')), g ? g.rows.map((r) => r.c) : [])),
    one('Live transfers', ['/admin/storage', DAYS30], (name, x, g) => with30(fig(name, num(sum(Object.values(x.live ?? {}).map((v) => v.transfers))), `${gbText(x.total_bytes)} held in all`), g ? g.rows.map((r) => r.l) : [])),
    one('Uploads finished, 24 h', [path('24h'), DAYS30], (name, d, g) => {
      const done = g ? g.rows.slice(0, -1).filter((r) => r.u) : [], avg = done.length > 6 ? sum(done.map((r) => sum(r.u.slice(0, 3)))) / done.length : null;
      return with30(fig(name, d.rows.length ? num(sum(d.rows.map((r) => sum((r.u ?? []).slice(0, 3))))) : '–', avg === null ? null : `Average day: ${avg < 10 ? avg.toFixed(1) : num(avg)}`), g ? g.rows.slice(0, -1).map((r) => (r.u ? sum(r.u.slice(0, 3)) : null)) : []);
    }),
    one('Requests that failed, 24 h', ['/admin/health', DAYS30], (name, x, g) => {
      const q = x.requests, u = g && usualRange(g.rows);
      return with30(fig(name, q?.total ? pct(q.failed / q.total) : '–', u ? `Usual range: ${pct(u[0])} to ${pct(u[1])}` : q?.total ? `${num(q.failed)} of ${num(q.total)}` : null), g ? g.rows.map((r) => (r.e?.[1] ? r.e[0] / r.e[1] : null)) : []);
    }),
    one('Monthly income', ['/admin/metrics', DAYS30, '/admin/storage'], (name, m, g, x) => with30(fig(name, Number.isFinite(m.mrr_gbp) ? `£${num(m.mrr_gbp)}` : '–', x && `Storage costs ${storageCost(x.total_bytes)} a month`), g ? g.rows.map((r) => r.m) : [])));
  const says = slot(['/admin/status'], (x) => [fine(`${x.state === 'maintenance' ? 'A maintenance notice is showing on Share.' : x.state === 'degraded' ? 'A fault notice is showing on Share.' : 'No notice is showing on Share.'} Lightning payments are ${lightningOn(x) ? 'on' : 'off'}.`)], { cls: 'slot gap' });
  return ['Overview', [need, cards, says]];
}

// ── Health ──────────────────────────────────────────────────────────────────
/** The two lists: what went wrong for someone, and what is normal. */
export function sortCodes(x) {
  const all = [...(x.browser ?? []).map((r) => ({ ...browserCode(r.context), n: r.n, id: r.context })), ...(x.server ?? []).map((r) => ({ ...workerCode(r), n: r.n, id: `${r.status} ${r.endpoint}` }))];
  const rank = { real: 0, detail: 1 }, byN = (a, b) => (rank[a.kind] ?? 0) - (rank[b.kind] ?? 0) || b.n - a.n;
  return [all.filter((r) => r.kind !== 'expected' && r.n > 0).sort(byN), all.filter((r) => r.kind === 'expected' && r.n > 0).sort(byN)];
}
const lower = (t) => t.charAt(0).toLowerCase() + t.slice(1);
/** The Dragon: Share's state in one line, always with its plain reason. It says nothing it can't know. */
export function dragon(status, health, now = nowS()) {
  const q = health?.requests, m = status?.maintenance;
  if (!status || !q) return 'The Dragon: no answer just now.';
  const rate = q.total ? q.failed / q.total : 0, many = q.failed >= 5, said = `${pct(rate)} of requests failed in the last day`;
  const planned = status.state === 'maintenance' && m?.scheduled_at > now;
  if (status.state === 'maintenance' && !planned) return 'The Dragon has fallen: a maintenance notice is showing.';
  if (many && rate >= 0.1) return `The Dragon has fallen: ${said}.`;
  if (status.state === 'degraded') return 'The Dragon sleeps: a fault notice is showing.';
  if (many && rate >= 0.01) return `The Dragon sleeps: ${said}.`;
  if (!q.total) return 'The Dragon: no requests in the last day, so nothing to go on.';
  return `The Dragon holds: ${said}, and ${planned ? 'work is planned for later' : 'no notice is showing'}.`;
}
export function healthPage() {
  const under = slot(['/admin/status', '/admin/health'], (s, x) => dragon(s, x), { cls: 'london', optional: ['/admin/status', '/admin/health'] });
  const main = slot(['/admin/health'], (x) => {
    const chart = h('div', { class: 'chart' }), [bad, normal] = sortCodes(x), d = x.day;
    if (x.first_byte) timeLine(chart, { rows: x.first_byte, get: (r) => r.slow, step: x.step, title: 'How long a download takes to start, slowest 1 in 20, ms', label: 'Slowest 1 in 20', unit: ' ms', note: (r) => plural(r.n, 'part sent', 'parts sent') });
    else chart.append(h('p', { class: 'empty' }, why(502)));
    const ms = (v) => (Number.isFinite(v) ? `${num(v)} ms` : '–'), q = x.requests, p = x.passes;
    const figs = [
      fig('Requests that failed, 24 h', q?.total ? pct(q.failed / q.total) : '–', q ? `${num(q.failed)} of ${num(q.total)}` : why(502)),
      fig('Download, typical', ms(d?.typical), 'To the first byte, 24 h'), fig('Download, slowest 1 in 20', ms(d?.slow), 'To the first byte, 24 h'),
      fig('Used passes tried again', num(p?.reused), 'Last 7 days'), fig('Passes with a bad signature', num(p?.bad_signature), 'Last 7 days')];
    const list = (rows, known, none) => h('div', { class: 'rows' }, rows.map((r) => h('div', { class: 'row' }, h('span', {}, r.label), h('span', { class: 'num' }, num(r.n)), h('span', { class: 'n full' }, `${r.means} Act on: ${lower(r.worry)}`), h('span', { class: 'id full' }, r.id))),
      !rows.length && h('p', { class: 'fine row-empty' }, known ? none : why(502)));
    const known = x.browser && x.server;
    return [h('div', { class: 'split' }, h('div', { class: 'panel' }, chart, fine('A failed request is one Share couldn’t answer. A closed link or a wrong password isn’t a failure. Times are GMT.', 'under')), h('div', { class: 'side-figs' }, h('div', { class: 'figs2' }, figs))),
      h('div', { class: 'cards two lists gap' }, h('section', {}, h2('Worth a look, last 7 days'), list(bad, known, 'Nothing.')), h('section', {}, h2('Normal, last 7 days'), list(normal, known, 'Nothing.')))];
  });
  // The messages behind the counts: kept one day, asked for only when opened.
  const lines = h('div', {}), more = h('details', { class: 'more gap', on: { toggle: async () => {
    if (!more.open || lines.dataset.asked) return;
    lines.dataset.asked = '1'; lines.replaceChildren(fine('Reading…'));
    const [w, b] = await Promise.all([call('GET', '/admin/client-errors-log'), call('GET', '/admin/ae-metrics')]);
    delete lines.dataset.asked;
    if (w.status !== 200 && b.status !== 200) return lines.replaceChildren(fine(why(w.status)));
    const rows = [...(w.data.entries ?? []).map((e) => [e.ts, 'Share', `${e.status} ${e.endpoint}`, e.msg]), ...(b.data.client_errors_detail ?? []).map((e) => [Date.parse(e.ts) / 1000, 'Their browser', e.context, [e.message, e.detail].filter(Boolean).join(' · ')])]
      .sort((a, z) => z[0] - a[0]).slice(0, 200);
    lines.replaceChildren(rows.length ? table(['When', 'Seen by', 'What', 'Message'], rows.map((r) => [london('row', r[0]), ...r.slice(1)]), [0, 2, 3], 'The last day, line by line') : fine('Nothing in the last day.'));
  } } }, h('summary', {}, 'The last day, line by line'), lines);
  return ['Health', [main, more], under];
}

// ── Storage ─────────────────────────────────────────────────────────────────
export function storagePage() {
  const main = slot(['/admin/storage'], (x) => {
    const c = h('div', { class: 'chart' }), row = (l, v) => [l, GB(v?.bytes ?? 0), `${gbText(v?.bytes)} · ${plural(v?.transfers ?? 0, 'transfer')}`], any = (v) => (v?.transfers ?? 0) > 0 || (v?.bytes ?? 0) > 0;
    const tiers = ['free', 'citizen', 'api', ...Object.keys(x.live ?? {}).filter((k) => !Object.hasOwn(TIER, k))].map((k) => row(TIER[k] ?? k, x.live?.[k]));
    const rest = [['My long test runs', x.soak], ['Still uploading, or given up', x.uploading], ['Waiting for the sweep', x.expired], ['Closed, still being cleared', x.deleted], ['No record found', x.unattached], ['Record can’t be read', x.unreadable]].filter(([, v]) => any(v)).map(([l, v]) => row(l, v));
    bars(c, [...tiers, ...rest]);
    const n = sum(Object.values(x.live ?? {}).map((v) => v.transfers));
    return h('div', { class: 'split' }, h('div', { class: 'panel' }, h2('Held now'), c, fine('Sizes are of the locked files, as stored. Nothing here can be tied to one transfer.', 'under')),
      h('div', { class: 'side-figs' }, h('div', { class: 'figs2' }, [
        fig('Held now', gbText(x.total_bytes), plural(n, 'live transfer')), fig('Storage cost', storageCost(x.total_bytes), 'A month, at this size'),
        fig('Of the space set aside', `${num(x.budget_band_pct ?? 0)}%`, `${num(GB((x.budget_gib ?? 0) * 1024 ** 3))} GB in all`), fig('Waiting for the sweep', num(x.expired?.transfers ?? 0), 'Three Tides: kept 48 hours, then cleared at 03:33 GMT')])));
  });
  return ['Storage', [main]];
}

// ── Status ──────────────────────────────────────────────────────────────────
export const lightningOn = (x) => x?.lightning_available !== false && x?.lightning_available !== undefined && x?.lightning_available !== null && x?.lightning_available !== 'false';
const NOTICE = { operational: 'None', maintenance: 'Planned work', degraded: 'A fault' };
/** The words Share's own banner makes of a notice (frontend/app/status-banner.js). */
export function noticeText(b) {
  if (b.state === 'operational') return null;
  const m = b.maintenance;
  if (b.state === 'maintenance' && m?.scheduled_at) return `Scheduled maintenance: ${new Date(m.scheduled_at * 1000).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })}${m.duration_minutes ? ` (${m.duration_minutes} min)` : ''}${m.description ? ` — ${m.description}` : ''}`;
  return b.message || (b.state === 'maintenance' ? 'Maintenance in progress.' : 'Some services are degraded — we are investigating.');
}
const localInput = (t) => { const d = new Date(t * 1000), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
export function statusPage() {
  const send = async (body, msg, done) => {
    msg.textContent = 'Saving…';
    const r = await call('POST', '/admin/status', { body });
    msg.textContent = r.status === 200 ? done : r.status === 400 ? `Not saved: ${r.data.error ?? 'check the words'}.` : `Not saved. ${why(r.status)}`;
    if (r.status === 200) { forget('/admin/status'); await main.reload({ fresh: true, force: true }); }
  };
  const said = say(), saidLn = say();
  const main = slot(['/admin/status'], (x) => {
    let state = Object.hasOwn(NOTICE, x.state) ? x.state : 'operational';
    const mw = x.maintenance, now = noticeText({ ...x, state });
    const start = h('input', { type: 'datetime-local', value: mw?.scheduled_at ? localInput(mw.scheduled_at) : '' }), mins = h('input', { type: 'number', min: '1', max: '10080', inputmode: 'numeric', value: mw?.duration_minutes ? String(mw.duration_minutes) : '' });
    const words = h('textarea', { rows: 3, maxlength: '200', value: mw?.description ?? x.message ?? '' });
    const preview = h('p', { class: 'say' }), form = h('div', { class: 'form' }), save = btn('Save', () => { const b = body(); if (b) send(b, said, b.state === 'operational' ? 'Saved. No notice is showing.' : 'Saved. The notice is showing.'); });
    const body = () => {
      if (state === 'operational') return { state, message: null, maintenance: null };
      const text = words.value.trim(), t = start.value ? Math.floor(new Date(start.value).getTime() / 1000) : null, m = Number(mins.value);
      if (state === 'maintenance' && t) return { state, message: null, maintenance: { scheduled_at: t, ...(Number.isInteger(m) && m > 0 ? { duration_minutes: m } : {}), ...(text ? { description: text } : {}) } };
      if (!text) { said.textContent = 'Write what people should read.'; words.focus(); return null; }
      return { state, message: text, maintenance: null };
    };
    const draw = () => {
      const plan = state === 'maintenance';
      form.replaceChildren(choice, ...(state === 'operational' ? [] : [...(plan ? [field('Starts', start, 'Empty: it has started.'), field('How long, in minutes', mins)] : []), field('What people read', words), h('div', {}, h('span', { class: 'lab' }, 'It will look like this'), preview)]), save, said);
      save.textContent = state === 'operational' ? 'Save' : 'Show the notice';
      show();
    };
    const show = () => {
      const t = start.value ? Math.floor(new Date(start.value).getTime() / 1000) : null, text = words.value.trim();
      preview.textContent = noticeText(state === 'maintenance' && t ? { state, maintenance: { scheduled_at: t, duration_minutes: Number(mins.value) || null, description: text } } : { state, message: text }) ?? '';
    };
    for (const el of [start, mins, words]) el.addEventListener('input', () => { said.textContent = ''; show(); });
    const choice = h('div', {}, h('span', { class: 'lab' }, 'Notice'), seg('Notice', Object.entries(NOTICE), state, (k) => { state = k; said.textContent = ''; draw(); }));
    draw();
    const on = lightningOn(x);
    const ln = seg('Lightning', [['off', 'Off'], ['on', 'On']], on ? 'on' : 'off', (k) => { if ((k === 'on') !== on) send({ lightning_available: k === 'on' ? 'phoenixd' : false }, saidLn, k === 'on' ? 'Lightning is on.' : 'Lightning is off.'); });
    return h('div', { class: 'cards two' },
      card(h2('Maintenance notice'), fine(now ? `Showing now: “${now}”` : 'Nothing is showing now.', 'mid2'), form, fine('It appears on Share, on Plans and on the Status page.', 'under')),
      card(h2('Lightning payments'), fine(on ? 'On. Share says Lightning can be used.' : 'Off until the node is ready.', 'mid2'), ln, saidLn));
  });
  return ['Status', [main]];
}

// ── Sandbox ─────────────────────────────────────────────────────────────────
let clearing;
export function sandboxPage() {
  const out = h('div', { class: 'gap', role: 'status' }), rail = h('select', {}, h('option', { value: 'identity' }, 'With an account'), h('option', { value: 'anonymous' }, 'Anonymous'));
  const live = h('input', { placeholder: 'rfs_test_live_…', maxlength: '80', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off' });
  const left = (d) => (Array.isArray(d.test_tokens) ? plural(d.test_tokens.length, 'test token') : plural(d.credits ?? 0, 'test credit'));
  const show = (title, rows, d) => {
    clearTimeout(clearing);
    out.replaceChildren(card(h('div', { class: 'headrow' }, h2(title), link('Copy it all', (e) => copyText(JSON.stringify(d, null, 2), e.currentTarget))),
      h('dl', { class: 'q' }, rows.map(([k, v]) => [h('dt', {}, k), h('dd', { class: 'f' }, v)])), fine('Shown once. It is cleared from this page after five minutes.', 'under')));
    clearing = setTimeout(() => out.replaceChildren(fine('Cleared.')), 5 * 60_000);
  };
  const run = async (b, path2, body, good) => {
    b.disabled = true;
    const r = await call('POST', path2, { body });
    b.disabled = false;
    if (r.status === 200) return good(r.data);
    out.replaceChildren(fine(r.data.error && r.status < 500 && r.status !== 401 ? `Share said no: ${r.data.error}` : why(r.status)));
  };
  const make = btn('Make keys', () => run(make, '/api/v1/admin/sandbox/activate', { rail: rail.value }, (d) => show('Test keys', [['Live key', d.live_key], ['Signing key', d.sign_key], ['Comes with', left(d)], ['Works until', london('full', d.expires_at)]], d)));
  const fill = btn('Refill', () => {
    const k = live.value.trim();
    if (!k.startsWith('rfs_test_live_')) { out.replaceChildren(fine('Paste a test key: it starts rfs_test_live_.')); return live.focus(); }
    run(fill, '/api/v1/admin/sandbox/reset', { live_key: k }, (d) => { live.value = ''; show('Refilled', [['Now has', left(d)], ['Refilled', london('full', d.reset_at)]], d); });
  }, true);
  const api = slot(['/admin/api-stats'], (d) => {
    const k = d.active_keys ?? {}, r = d.requests_30d ?? {}, a = d.api_attach ?? {};
    return [h2('The API in use'), h('div', { class: 'figs3' },
      fig('Keys in use', k.kv_available === false ? '–' : num(k.active), k.kv_available === false ? why(502) : `${num(k.provisioned)} made`),
      fig('Paid requests, 30 days', r.ae_available === false ? '–' : num(r.billable), r.ae_available === false ? why(502) : `${num(r.pro_bono)} more on Pro Bono`),
      fig('Uploads through the API, 30 days', a.ae_available === false ? '–' : num(a.api_transfers), a.ae_available === false ? why(502) : `of ${num(a.total_transfers)} in all`))];
  }, { cls: 'card span' });
  return ['Sandbox', [h('p', { class: 'lead' }, 'For testing the API without touching real use. Never send a real file through it.'), h('div', { class: 'cards two' },
    card(h2('Make test keys'), h('div', { class: 'form' }, field('Account type', rail), make)), card(h2('Refill test credits'), h('div', { class: 'form' }, field('Test key', live), fill)), api), out]];
}
