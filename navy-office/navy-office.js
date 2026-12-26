// navy-office.js — Navy Office: signing in, the sidebar, and which page is on screen
// (Navy-Office-Design-1 · 22 Dec 2026; design: private strategy/docs/design/Navy-Office-Design-v1.md).
//
// Served by the Worker on admin.share.refueler.io behind Cloudflare Access; its headers are in
// worker/src/admin_headers.js: only our own files run, no inline style, Trusted Types with no policy.
// The page and its API share that one origin, so every request path is relative.
//
//   dom.js elements and small pieces · data.js requests · charts.js charts
//   growth-view.js · pages.js · transfers-view.js · reports-view.js (Cases) · codes.js
//
// The key is kept in this tab only (sessionStorage) and sent as X-Admin-Key. GET /admin/reports/whoami
// says whose it is; a helper's key sees Cases only, and the Worker refuses it everything else.

import { h, link, london, nowS } from './dom.js';
import { setKey, call, newPage, refresh, load } from './data.js';
import { growthPage, usePage } from './growth-view.js';
import { overviewPage, healthPage, storagePage, statusPage, sandboxPage } from './pages.js';
import { transfersPage } from './transfers-view.js';
import * as Cases from './reports-view.js';

const PAGES = [
  ['Daily', { overview: ['Overview', overviewPage], growth: ['Growth', growthPage] }],
  ['Weekly', { transfers: ['Transfers', transfersPage], health: ['Health', healthPage], storage: ['Storage', storagePage] }],
  ['When needed', { cases: ['Cases'], status: ['Status', statusPage], sandbox: ['Sandbox', sandboxPage] }],
];
const ALL = Object.assign({}, ...PAGES.map(([, p]) => p));
const OLD = { metrics: 'health', data: 'transfers', reports: 'cases', ops: 'status', api: 'sandbox' };   // addresses before 11 Jan 2027
const KEY = 'dash_key', $ = (id) => document.getElementById(id), phone = matchMedia('(max-width: 820px)');
let role = '', openCases = 0;

function where() {
  const [p, sub] = location.hash.slice(1).split('/'), page = Object.hasOwn(ALL, p) ? p : Object.hasOwn(OLD, p) ? OLD[p] : 'overview';
  return role === 'helper' ? ['cases'] : [page, sub];
}

// ── The sidebar ─────────────────────────────────────────────────────────────
const theme = () => document.documentElement.dataset.theme;
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('rs-theme', t); } catch { /* not kept; fine */ }
}
function signOut() { sessionStorage.removeItem(KEY); location.reload(); }
function side() {
  const [page] = where(), groups = role === 'helper' ? [['When needed', { cases: ALL.cases }]] : PAGES;
  const nav = h('nav', { class: 'nav', 'aria-label': 'Navy Office' }, groups.map(([g, items]) => [h('h2', {}, g), Object.entries(items).map(([k, [t]]) =>
    h('a', { href: `#${k}`, 'aria-current': k === page ? 'page' : null }, t, k === 'cases' && openCases > 0 && h('span', { class: 'count', 'aria-label': `${openCases} open` }, String(openCases))))]));
  const other = theme() === 'paper' ? ['carbon', 'Carbon'] : ['paper', 'Paper'];
  const foot = h('div', { class: 'foot' }, role === 'helper' && h('span', { class: 'fine' }, 'Helper’s key: Cases only'),
    link(other[1], () => { setTheme(other[0]); side(); }, `Change to ${other[1]}`), link('Sign out', signOut));
  $('side').replaceChildren(h('div', { class: 'brand' }, 'Refueler', h('span', { class: 'slash' }, ' / '), h('span', { class: 'part' }, 'Navy Office')), ...(phone.matches ? [h('details', { class: 'menu' }, h('summary', {}, 'Menu'), nav, foot)] : [nav, foot]));
}

// ── The page on screen ──────────────────────────────────────────────────────
// Asked again once a minute while the tab is in view. A card changes only when its figures do, and
// never while it is being used.
const asof = h('span', { class: 'asof', 'aria-live': 'off' });
const checked = () => { asof.replaceChildren(`Checked ${london('clock', nowS())} `, link('Refresh', () => again({ fresh: true }), 'Refresh this page')); };
async function again(opts) {
  if (role !== 'admin') return;
  await Promise.all([refresh(opts), count(opts?.fresh)]);
  checked();
}
async function count(fresh) {
  const r = await load('/admin/reports/register', fresh), n = r.status === 200 ? (r.data.rows ?? []).filter((c) => c.decision === 'open').length : openCases;
  if (n !== openCases) { openCases = n; side(); }
}
function draw() {
  const [page, sub] = where(), cases = page === 'cases';
  newPage();
  $('cases').hidden = !cases;
  $('view').hidden = cases;
  let title = 'Cases';
  if (cases) Cases.shown();
  else {
    const [t, kids, under] = page === 'growth' && sub === 'use' ? usePage() : ALL[page][1]();   // under: its London name
    title = t;
    checked();
    $('view').replaceChildren(h('div', { class: 'head' }, h('h1', {}, t), asof, typeof under === 'string' ? h('p', { class: 'london' }, under) : under), ...kids.flat(9).filter(Boolean));
  }
  side();
  document.title = `${title} · Navy Office`;
}
addEventListener('hashchange', () => { if (!role) return; draw(); scrollTo(0, 0); $('page').focus({ preventScroll: true }); });
phone.addEventListener('change', () => { if (role) side(); });
setInterval(() => { if (!document.hidden) again(); }, 60_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) again(); });

// ── Signing in ──────────────────────────────────────────────────────────────
async function enter(key) {
  setKey(key);
  const r = await call('GET', '/admin/reports/whoami');
  if (r.status === 200 && ['admin', 'helper'].includes(r.data.role)) role = r.data.role;
  if (!role) return r.status;
  sessionStorage.setItem(KEY, key);
  $('gate').remove();
  $('shell').hidden = false;
  Cases.mount({ role, changed: () => { if (role === 'admin') count(true); } });
  draw();
  if (role === 'admin') count();
  return 200;
}
async function signIn() {
  const key = $('key').value.trim(), msg = $('gate-msg');
  if (!key) return $('key').focus();
  msg.textContent = 'Checking…';
  const status = await enter(key);
  if (status === 200) return;
  msg.textContent = status === 401 ? 'Key ceremony has failed.' : status === 429 ? 'Too many tries. Wait a minute.' : 'Couldn’t reach Share. Try again shortly.';
  if (status === 401) $('key').select();
}
$('go').addEventListener('click', signIn);
$('key').addEventListener('keydown', (e) => { if (e.key === 'Enter') signIn(); });
const kept = sessionStorage.getItem(KEY);
const back = kept ? await enter(kept) : 0;
if (back === 401) sessionStorage.removeItem(KEY);
if (back !== 200) { $('gate').hidden = false; $('key').focus(); if (kept && back !== 401) $('gate-msg').textContent = 'Couldn’t reach Share. Reload to try again.'; }
