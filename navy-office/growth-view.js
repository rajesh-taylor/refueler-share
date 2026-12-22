// growth-view.js — Growth, and How Share is used (Navy-Office-Design-1 · 22 Dec 2026).
// Everything comes from one answer, GET /admin/growth?range=…; flags are changed through
// /admin/news-events. The price is mempool.space's, read by the Worker once an hour: this page never
// asks for it.

import { h, h2, fine, fig, field, link, seg, subnav, table, sureButton, saveFile, card, say, num, gbp, day, when, london, nowS } from './dom.js';
import { call, forget, slot, why, refresh } from './data.js';
import { growthChart, columns, sample, square, pennant, releaseMark, SERIES } from './charts.js';

const KEEP = 'no-bitcoin';                       // the switch, remembered in this browser; starts on
const bitcoinOn = () => { try { return localStorage.getItem(KEEP) !== 'off'; } catch { return true; } };
const SPAN = { '24h': '24 hours', '7d': '7 days', '30d': '30 days', '90d': '90 days', all: 'all' };
const EACH = { '24h': 'an hour', '7d': 'every four hours', '30d': 'a day', '90d': 'a day', all: 'a day' };
export const sum = (a) => a.reduce((x, y) => x + (y ?? 0), 0);
const phone = matchMedia('(max-width: 820px)');
const st = { range: '30d', edit: null, pick: null };

/** Rows with the running total beside each: base is everything before the window. */
export function running(d) {
  const t = [...d.base];
  return d.rows.map((r) => { r.p?.slice(0, 3).forEach((v, i) => { t[i] += v; }); return { ...r, run: [...t] }; });
}
const NAV = (cur) => subnav([['growth', 'Growth'], ['growth/use', 'How Share is used']], cur);
export const path = (range) => `/admin/growth?range=${range}`;

export function growthPage() {
  st.edit = null;
  const words = () => `One point ${EACH[st.range]}. Times are GMT.`;
  const each = h('span', { class: 'fine hide-s' }, words());
  const redraw = () => main.reload({ force: true });
  const ranges = (all) => seg('Time range', ['24h', '7d', '30d', '90d', ...(all ? ['all'] : [])].map((r) => [r, r === 'all' ? 'All' : r]), st.range, (r) => { st.range = r; st.edit = null; each.textContent = words(); main.retarget([path(r)]); });
  let picker = ranges(st.range === 'all');
  const btc = h('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(bitcoinOn()), on: { click: () => {
    const on = !bitcoinOn();
    try { localStorage.setItem(KEEP, on ? 'on' : 'off'); } catch { /* not kept */ }
    btc.setAttribute('aria-checked', String(on)); redraw();
  } } }, h('span', { class: 'knob', 'aria-hidden': 'true' }), 'Bitcoin price');
  const main = slot([path(st.range)], draw);
  return ['Growth', [h('div', { class: 'tabs' }, picker, btc, each, h('span', { class: 'right' }, NAV('growth'))), main]];

  function draw(d) {
    if (d.saved_days > 90 && picker.childElementCount === 4) { const p = ranges(true); picker.replaceWith(p); picker = p; }
    if (!d.rows.length) return [h('p', { class: 'empty' }, 'The counts aren’t answering. They try again every minute.'), flagsBox(d.flags, redraw)];
    const rows = running(d), on = bitcoinOn(), last = rows.at(-1), priced = rows.filter((r) => Number.isFinite(r.btc)), has = on && priced.length > 0;
    const chart = h('div', { class: 'chart' });
    growthChart(chart, { rows, step: d.step, flags: d.flags, releases: d.releases, btc: on, H: phone.matches ? 380 : 590, onFlag: pick });
    const move = priced.length > 1 ? (priced.at(-1).btc / priced[0].btc - 1) * 100 : null, span = st.range === 'all' ? 'since the first day' : `in ${SPAN[st.range]}`;
    const figs = SERIES.map(([n], i) => fig(`${n} passes`, num(sum(rows.map((r) => r.p?.[i]))), span));
    if (has) figs.push(fig('Bitcoin', gbp(priced.at(-1).btc), move === null ? null : `${move >= 0 ? 'Up' : 'Down'} ${Math.abs(move).toFixed(1)}% ${span}`));
    const key = h('div', { class: 'key' }, SERIES.map(([n, c], i) => h('span', {}, sample(`s${c}`), n, h('b', {}, num(last.run[i])))),
      has && h('span', {}, sample('px'), 'Bitcoin', h('b', {}, gbp(priced.at(-1).btc))), h('span', {}, pennant(), 'Flag'), h('span', {}, releaseMark(), 'Release'));
    const price = !on ? null : d.price?.now ? `Price: mempool.space, ${london('clock', d.price.now.t)} on ${london('day', d.price.now.t)}.` : 'Price: mempool.space. No price in the last few hours.';
    return [
      !d.ae_available && fine('Today’s counts aren’t answering, so the last day may be missing.', 'mid2'),
      h('div', { class: 'split' }, h('div', { class: 'panel' }, key, chart, price && fine(price, 'under')),
        h('div', { class: 'side-figs' }, h('div', { class: 'figs2' }, figs), flagsBox(d.flags, redraw))),
      details(rows, d),
    ];
  }
}

// ── The table and the ways out ──
let open = false;
function details(rows, d) {
  const btc = bitcoinOn();
  const list = [...rows].reverse();
  const c4 = (v) => (v ? num(sum(v.slice(0, 3))) : '–');
  const box = h('details', { class: 'more', on: { toggle: () => { open = box.open; } } }, h('summary', {}, 'Show as a table'),
    table(['Period', 'Pro Bono', 'Citizen', 'API', 'My tests', 'Uploads finished', 'Downloads finished', ...(btc ? ['Bitcoin'] : [])],
      list.map((r) => [when(r.t, d.step), ...[0, 1, 2, 3].map((i) => (r.p ? num(r.p[i]) : '–')), c4(r.u), c4(r.d), ...(btc ? [gbp(r.btc)] : [])]), [0, 1, 2, 3, 4, 5, 6, 7], 'New in each period'));
  box.open = open;
  const msg = say();
  const copy = link('Save a copy of every day', async () => {
    const r = await call('GET', path('all'));
    if (r.status !== 200) { msg.textContent = why(r.status); return; }
    saveFile(`navy-office-totals-${new Date().toISOString().slice(0, 10)}.json`, r.data);
    msg.textContent = `Saved. ${num(r.data.rows.length)} days, counts only.`;
  });
  return [h('div', { class: 'ways' }, copy, link('Print', () => print())), msg, box];
}

// ── Flags ──
function pick(id, hover) {
  st.pick = id;
  for (const r of document.querySelectorAll('[data-row]')) r.classList.toggle('on', r.dataset.row === id);
  for (const f of document.querySelectorAll('.flag')) f.classList.toggle('on', f.dataset.flag === id);
  if (!hover) document.querySelector('[data-row].on')?.scrollIntoView({ block: 'nearest' });
}
function flagsBox(flags, redraw) {
  const edit = (id) => { st.edit = id; redraw().then(() => document.querySelector('.flagform input')?.focus()); };
  const rows = h('div', { class: 'rows' }, st.edit === 'new' && flagForm({ id: 'new', date: new Date().toISOString().slice(0, 10), label: '', note: '' }, redraw),
    [...flags].reverse().map((f) => (st.edit === f.id ? flagForm(f, redraw)
      : h('div', { class: st.pick === f.id ? 'row on' : 'row', 'data-row': f.id }, h('span', {}, f.label || f.note), h('span', { class: 'acts' }, link('Edit', () => edit(f.id), `Edit flag: ${f.label || f.note}`)),
        h('span', { class: 'when' }, day(Date.parse(`${f.date}T12:00:00Z`) / 1000)), f.label && f.note && h('span', { class: 'n full' }, f.note)))),
    !flags.length && st.edit !== 'new' && h('p', { class: 'fine' }, 'None yet. A flag marks a day on the chart.'));
  return h('div', { class: 'flagsbox' }, h('div', { class: 'headrow' }, h2('Flags'), st.edit === null && link('Add a flag', () => edit('new'))), rows);
}
function flagForm(f, redraw) {
  const label = h('input', { value: f.label ?? '', maxlength: '60', name: 'label', autocomplete: 'off' }), note = h('input', { value: f.note ?? '', maxlength: '200', name: 'note', autocomplete: 'off' });
  const date = h('input', { type: 'date', value: f.date, name: 'date' }), msg = say();
  const done = () => { st.edit = null; forget('/admin/growth'); return redraw(); };
  let busy = false;
  const send = async (method, id, body) => {
    if (busy) return;
    busy = true; msg.textContent = 'Saving…';
    const r = await call(method, `/admin/news-events${id ? `/${id}` : ''}`, { body });
    busy = false;
    if (r.status === 200 || r.status === 201) return done();
    msg.textContent = r.status === 404 ? 'That flag isn’t there any more.' : r.status === 400 ? 'Check the date and the words.' : why(r.status);
  };
  const save = () => {
    if (!label.value.trim()) return label.focus();
    if (!date.value) return date.focus();
    // The counts an older flag may carry go back with it, so an edit loses nothing.
    const { id, created_at, ...rest } = f;
    send(f.id === 'new' ? 'POST' : 'PUT', f.id === 'new' ? null : f.id, { ...rest, label: label.value.trim(), note: note.value.trim(), date: date.value });
  };
  const keys = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); save(); } if (e.key === 'Escape') { st.edit = null; redraw(); } };
  return h('div', { class: 'flagform', role: 'group', 'aria-label': 'Flag', on: { keydown: keys } }, field('What happened', label), field('Date', date), field('Note, if any', note),
    h('div', { class: 'acts mid' }, h('button', { type: 'button', class: 'btn', on: { click: save } }, 'Save'), link('Cancel', () => { st.edit = null; redraw(); }),
      f.id !== 'new' && sureButton('Remove', 'Remove for good?', () => send('DELETE', f.id))), msg);
}

// ── How Share is used: twelve weeks, whole weeks only ──
const REAL = [['real', 'People', 'b1'], ['tests', 'My tests', 'b2']], ENDS = [['done', 'Finished', 'b1'], ['failed', 'Failed', 'b2']];
const keyOf = (sets) => h('div', { class: 'key' }, sets.map(([, l, c]) => h('span', {}, square(c), l)));
export function weeks(rows) {
  const days = rows.filter((r) => r.t < Math.floor(nowS() / 86400) * 86400).slice(-84), out = [];   // finished days
  for (let i = days.length; i > 0; i -= 7) {
    const w = days.slice(Math.max(0, i - 7), i), of = (k, a, b) => sum(w.map((r) => sum((r[k] ?? []).slice(a, b))));
    out.unshift({ t: w.at(-1).t, real: of('u', 0, 3), tests: of('u', 3, 4), done: of('d', 0, 3), failed: sum(w.map((r) => r.x)) });
  }
  return out;
}
export function usePage() {
  const body = slot([path('90d')], (d) => {
    const w = weeks(d.rows), a = h('div', { class: 'chart' }), b = h('div', { class: 'chart' }), first = d.rows.find((r) => sum(r.d ?? []) > 0);
    if (!w.length) return h('p', { class: 'empty' }, 'No figures yet.');
    columns(a, { rows: w, sets: REAL, title: 'Finished uploads a week' });
    columns(b, { rows: w, sets: ENDS, title: 'Downloads a week, my tests left out' });
    const tbl = table(['Week to', 'Uploads', 'My test uploads', 'Downloads finished', 'Downloads failed'], [...w].reverse().map((r) => [day(r.t), num(r.real), num(r.tests), num(r.done), num(r.failed)]), [0, 1, 2, 3, 4], 'Twelve weeks');
    return [h('div', { class: 'cards two' },
      card(h2('New transfers'), keyOf(REAL), a, fine('Test passes and long test runs are kept apart. An upload I make on the site like anyone else counts as a person’s.', 'under')),
      card(h2('Finished and failed downloads'), keyOf(ENDS), b, fine(`Finished: the last part was sent. Failed: the page gave up; the person may have tried again. ${first ? `Finished downloads are counted from ${day(first.t)}.` : 'No finished download has been counted yet.'}`, 'under'))),
    h('details', { class: 'more' }, h('summary', {}, 'Show as a table'), tbl)];
  });
  return ['How Share is used', [h('div', { class: 'tabs' }, h('span', { class: 'fine' }, 'Twelve weeks, up to yesterday. Weekly totals only: never a transfer, a person or an address.'), h('span', { class: 'right' }, NAV('growth/use'))), body]];
}
phone.addEventListener('change', () => refresh({ force: true }));
