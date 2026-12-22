// data.js — every request Navy Office makes (Navy-Office-Design-1 · 22 Dec 2026).
// The page and its API share one origin (admin.share.refueler.io), so paths are relative.
//
// slot() is one card: it asks for what it needs, draws itself, and is asked again once a minute.
// A request that fails spoils its own card and no other. A route this Worker doesn't have yet
// answers 404 and reads "No figures yet".

import { h, nowS } from './dom.js';

let key = '';
export const setKey = (k) => { key = k; };

/** → { status, data }. status 0: nothing came back. Never throws. */
export async function call(method, path, { body, headers = {} } = {}) {
  try {
    const res = await fetch(path, { method, cache: 'no-store', headers: { 'X-Admin-Key': key, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body) });
    let data = {};
    try { data = (await res.json()) ?? {}; } catch { /* not JSON */ }
    return { status: res.status, data };
  } catch { return { status: 0, data: {} }; }
}

// Answers are shared: two cards that need the same route ask once.
const seen = new Map();
const MIN = 60, KEEP = { '/admin/storage': 15 * MIN };       // storage reads the whole bucket
export function load(path, fresh = false) {
  const had = seen.get(path), age = KEEP[path] ?? 50;
  if (had && !fresh && (had.waiting || nowS() - had.at < age)) return had.answer;
  const one = { at: nowS(), waiting: true };
  one.answer = call('GET', path).then((r) => { one.waiting = false; if (r.status !== 200) seen.delete(path); return { ...r, at: one.at }; });
  seen.set(path, one);
  return one.answer;
}
export const forget = (prefix) => { for (const k of [...seen.keys()]) if (k.startsWith(prefix)) seen.delete(k); };

/** Why a card is empty, in plain words. */
export function why(status) {
  if (status === 0) return 'Couldn’t reach Share. It tries again every minute.';
  if (status === 401) return 'Not allowed. Reload the page and sign in again.';
  if (status === 404) return 'No figures yet.';
  if (status === 429) return 'Too many requests. It tries again in a minute.';
  return 'No answer just now. It tries again every minute.';
}

let slots = [];
export const newPage = () => { slots = []; };
/** One card. draw(...data) gives its contents; optional: paths that may be missing (null is passed);
 *  name: what to call the card when its figures don't come. */
export function slot(paths, draw, { cls = 'slot', optional = [], name = null } = {}) {
  const el = h('div', { class: cls, 'aria-busy': 'true' });
  let sig, turn = 0, forced = false;
  el.reload = async ({ fresh = false, force = false } = {}) => {
    const mine = ++turn, want = paths;
    forced ||= force;
    const got = await Promise.all(want.map((p) => load(p, fresh)));
    if (mine !== turn || !slots.includes(el)) return;                 // asked again since, or another page is on screen
    const bad = got.find((g, i) => g.status !== 200 && !optional.includes(want[i]));
    const next = JSON.stringify(got.map((g) => [g.status, { ...g.data, generated_at: 0 }]));
    // Nothing new, or someone is using this card: leave it as it is.
    if (!forced && sig !== undefined && (next === sig || el.contains(document.activeElement))) return;
    sig = next; forced = false;
    el.removeAttribute('aria-busy');
    const kids = bad ? [name && h('p', { class: 'fine' }, name), h('p', { class: 'empty' }, why(bad.status))] : draw(...got.map((g) => (g.status === 200 ? g.data : null)));
    el.replaceChildren(...[kids].flat(9).filter(Boolean));
  };
  /** Ask somewhere else (another time range); what is on screen stays until the answer is here. */
  el.retarget = (to) => { paths = to; return el.reload({ force: true }); };
  slots.push(el);
  el.reload();
  return el;
}
export const refresh = (opts) => Promise.all(slots.map((x) => x.reload(opts)));
