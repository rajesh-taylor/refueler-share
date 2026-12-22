// dom.js — how Navy Office draws (Navy-Office-Design-1 · 22 Dec 2026). DOM calls only, never an HTML
// string: the page runs under Trusted Types with no policy (worker/src/admin_headers.js), so a string
// sent to innerHTML would throw. Text from the Worker always lands as text.

const NS = 'http://www.w3.org/2000/svg';
const clean = (kids) => kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false);

/** One HTML element. props: class, on: { event: fn }, attributes, or DOM properties (value, hidden…). */
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'on') for (const [n, f] of Object.entries(v)) e.addEventListener(n, f);
    else if (k === 'class') e.className = v;
    else if (k in e && typeof v !== 'string') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  if (typeof props.value === 'string') e.value = props.value;   // a <select> or <textarea> has no value attribute
  e.append(...clean(kids));
  return e;
}
/** One SVG element. Colours are CSS classes: the page allows no inline style. */
export function s(tag, at = {}, ...kids) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(at)) if (v !== undefined) e.setAttribute(k, v);
  e.append(...clean(kids));
  return e;
}

// ── Numbers and times. Charts are in GMT (the days we keep are UTC days); clock times on lists are London's. ──
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const D = (t) => new Date(t * 1000), two = (n) => String(n).padStart(2, '0');
export const weekday = (t) => WD[D(t).getUTCDay()];
export const day = (t) => `${D(t).getUTCDate()} ${MON[D(t).getUTCMonth()]}`;
export const clock = (t) => `${two(D(t).getUTCHours())}:00`;
export const when = (t, step) => (step >= 86400 ? `${weekday(t)} ${day(t)}` : `${weekday(t)} ${day(t)}, ${clock(t)}`);
export const num = (v) => (Number.isFinite(v) ? Math.round(v).toLocaleString('en-GB') : '–');
export const gbp = (v) => (Number.isFinite(v) ? '£' + num(v) : '–');
export const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const LONDON = (o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour12: false, ...o });
const F = { clock: LONDON({ hour: '2-digit', minute: '2-digit' }), row: LONDON({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
  day: LONDON({ day: 'numeric', month: 'short' }), full: LONDON({ weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }) };
/** London time: clock 16:04 · row 22 Dec, 16:04 · day 22 Dec · full Tue 22 Dec, 16:04 GMT */
export const london = (f, t) => (Number.isFinite(t) && t > 0 ? F[f].format(D(t)) : '–');
export const nowS = () => Math.floor(Date.now() / 1000);

// ── The small pieces every page is made of ──
/** One figure: label, value, note. A trailing unit (ms, GB) is set smaller. */
export function fig(label, value, note) {
  const m = /^(.+) (ms|GB)$/.exec(value);
  return h('div', { class: 'fig' }, h('div', { class: 'l' }, label), h('div', { class: 'v' }, m ? [m[1], h('small', {}, ` ${m[2]}`)] : value), note && h('div', { class: 'n' }, note));
}
export const h2 = (t) => h('h2', { class: 'sub' }, t);
export const fine = (t, cls = '') => h('p', { class: `fine ${cls}`.trim() }, t);
export const field = (label, control, hint) => h('label', {}, h('span', { class: 'lab' }, label), control, hint && h('span', { class: 'hint' }, hint));
export const btn = (t, f, ghost) => h('button', { type: 'button', class: ghost ? 'btn ghost' : 'btn', on: { click: f } }, t);
export const link = (t, f, name) => h('button', { type: 'button', class: 'link', 'aria-label': name, on: { click: f } }, t);
export const card = (...k) => h('section', { class: 'card' }, ...k);
export const say = () => h('p', { class: 'msg', role: 'status' });
/** One choice out of a few. Returns the row; row.pick(key) moves the mark without calling back. */
export function seg(label, items, current, pick) {
  const bs = items.map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(k === current), on: { click: () => { row.pick(k); pick(k); } } }, t));
  const row = h('div', { class: 'seg', role: 'group', 'aria-label': label }, bs);
  row.pick = (k) => bs.forEach((b, i) => b.setAttribute('aria-pressed', String(items[i][0] === k)));
  return row;
}
export const subnav = (items, current) => h('nav', { class: 'seg', 'aria-label': 'Within this page' }, items.map(([k, t]) => h('a', { href: `#${k}`, 'aria-current': k === current ? 'page' : null }, t)));
/** mono: which columns hold figures, dates or IDs. */
export const table = (cols, rows, mono = [], name) => h('div', { class: 'scroll', tabindex: 0, role: 'region', 'aria-label': name ?? 'Table' },
  h('table', {}, h('thead', {}, h('tr', {}, cols.map((c) => h('th', { scope: 'col' }, c)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c, i) => h('td', { class: mono.includes(i) ? 'f' : null }, c)))))));
/** A question asked twice: the first press changes the words, the second does it. */
export function sureButton(text, sure, run) {
  const b = link(text, () => { if (b.dataset.sure) return run(b); b.dataset.sure = '1'; b.textContent = sure; });
  b.addEventListener('blur', () => { delete b.dataset.sure; b.textContent = text; });
  return b;
}
/** Hands the reader a file made on this page. */
export function saveFile(name, value) {
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(value, null, 2) + '\n'], { type: 'application/json' })), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
export async function copyText(text, b, done = 'Copied') {
  const was = b.textContent;
  try { await navigator.clipboard.writeText(text); b.textContent = done; } catch { b.textContent = 'Copy failed'; }
  setTimeout(() => { b.textContent = was; }, 2000);
}
