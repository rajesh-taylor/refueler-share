// transfers-view.js — Transfers: what is on Share now, and one transfer looked up
// (OSA-Tools-4 · 23 Oct 2026, was the Execution Dock; redrawn in Navy-Office-Design-1 · 22 Dec 2026).
//
// The list comes from GET /admin/execution-dock (an index in KV, the newest 200). Recheck and Find read
// the transfer itself (GET /admin/reports/lookup, R2: the source of truth) and say where the list is wrong.
//   • never a size (not kept), a download count (it would record what a recipient does) or a file name
//   • a pasted link is cut at the # before anything runs (guard), so the key part never lands in a
//     field or a request; the transfer ID travels in X-Transfer-UUID only

import { h, btn, link, fig, seg, field, say, num, london, nowS, copyText } from './dom.js';
import { call, load, slot, why } from './data.js';
import { guard, uuidIn, ONLY_8 } from './reports-view.js';

const TIER = { free: 'Pro Bono', citizen: 'Citizen', api: 'API' };
const LIVE = { live: 'Live', expired: 'Ended', gone: 'Gone', removed: 'Closed by a case', not_found: 'No such link' };   // the transfer itself
const AGREES = { active: ['live'], active_nudge: ['live'], expired: ['expired'], collected: ['gone'], purged: ['gone', 'not_found'] };
const isLive = (r) => r.status === 'active' || r.status === 'active_nudge';
const tier = (k) => TIER[k] ?? k ?? '–';
export const stateOf = (r) => (isLive(r) ? (r.upload_complete === false ? 'Uploading' : 'Live') : r.status === 'collected' ? `Collected ${london('day', r.collected_at)}` : r.status === 'purged' ? 'Ended and cleared' : 'Ended');
export function ends(t, now = nowS()) {
  const left = (t - now) / 3600;
  return left < 0 ? london('row', t) : left < 48 ? `in ${Math.max(1, Math.round(left))} h` : `in ${Math.round(left / 24)} days`;
}
/** Where the list and the transfer itself disagree. A minute either way counts as the same. */
export function compare(r, L) {
  const d = {}, off = (a, b) => Math.abs((a ?? 0) - (b ?? 0)) > 60;
  if (!(AGREES[r.status] ?? []).includes(L.state)) d.state = LIVE[L.state] ?? L.state;
  if (L.state === 'live' || L.state === 'expired') {
    if (L.tier !== r.tier) d.tier = tier(L.tier);
    if (off(L.created_at, r.created_at)) d.created = london('row', L.created_at);
    if (off(L.expires_at, r.expiry_timestamp)) d.ends = london('row', L.expires_at);
    if (!d.state && typeof r.upload_complete === 'boolean' && r.upload_complete !== L.upload_complete) d.state = L.upload_complete ? 'Upload finished' : 'Still uploading';
  }
  return d;
}

const PAGE = 10;
const SHOW = { live: 'Live', ended: 'Ended', all: 'All' };
export function transfersPage() {
  const S = { show: 'live', n: PAGE, checks: {}, hit: null, extra: null, rows: [] };
  const msg = say(), input = h('input', { autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'https://share.refueler.io/?uuid=…' });
  const lookup = (uuid) => call('GET', '/admin/reports/lookup', { headers: { 'X-Transfer-UUID': uuid } });
  const redraw = () => list.reload({ force: true });
  const chosen = () => S.rows.filter((r) => S.show === 'all' || isLive(r) === (S.show === 'live'));

  async function recheck(r, b) {
    b.disabled = true; b.textContent = 'Checking…';
    const a = await lookup(r.uuid);
    if (a.status !== 200) { b.disabled = false; b.textContent = 'Recheck'; msg.textContent = why(a.status); return; }
    S.checks[r.uuid] = { at: nowS(), diffs: compare(r, a.data) };
    await redraw();
    document.querySelector(`[data-t="${r.uuid.slice(0, 8)}"] button`)?.focus();
  }
  function row(r) {
    const c = S.checks[r.uuid], d = c?.diffs ?? {}, n = Object.keys(d).length;
    const cell = (label, text, k, mono) => h('td', { 'data-l': label, class: mono ? 'f' : null }, text, d[k] && h('span', { class: 'wrong' }, `In truth: ${d[k]}`));
    return h('tr', { 'data-t': r.uuid.slice(0, 8), class: r.uuid === S.hit ? 'on' : null }, h('td', { class: 'f' }, r.uuid.slice(0, 8)), cell('Tier', tier(r.tier), 'tier'), cell('State', stateOf(r), 'state'), cell('Created', london('row', r.created_at), 'created', true),
      cell(isLive(r) ? 'Ends' : 'Ended', ends(r.expiry_timestamp), 'ends', true),
      h('td', { class: 'do' }, h('span', { class: 'acts' }, link(c ? 'Check again' : 'Recheck', (e) => recheck(r, e.currentTarget), `Recheck ${r.uuid.slice(0, 8)}`), link('Copy ID', (e) => copyText(r.uuid, e.currentTarget), `Copy the transfer ID of ${r.uuid.slice(0, 8)}`)),
        c && h('span', { class: 'check' }, n ? `The list is wrong in ${num(n)} place${n > 1 ? 's' : ''}` : `Checked ${london('clock', c.at)}: the list is right`)));
  }
  /** Found, but not in the list: a row of its own, from the transfer itself. */
  function extra({ uuid, L }) {
    const has = L.state === 'live' || L.state === 'expired';
    return h('tr', { class: 'on' }, h('td', { class: 'f' }, uuid.slice(0, 8)), h('td', { 'data-l': 'Tier' }, has ? tier(L.tier) : '–'), h('td', { 'data-l': 'State' }, has && !L.upload_complete ? 'Uploading' : LIVE[L.state] ?? L.state), h('td', { 'data-l': 'Created', class: 'f' }, has ? london('row', L.created_at) : '–'),
      h('td', { 'data-l': 'Ends', class: 'f' }, has ? ends(L.expires_at) : '–'), h('td', { class: 'do' }, h('span', { class: 'acts' }, link('Copy ID', (e) => copyText(uuid, e.currentTarget))), h('span', { class: 'check' }, 'Not in the list')));
  }
  const list = slot(['/admin/execution-dock'], (d) => {
    S.rows = Array.isArray(d.transfers) ? d.transfers.filter((r) => typeof r.uuid === 'string') : [];
    const rows = chosen(), now = nowS(), alive = S.rows.filter(isLive), soon = alive.filter((r) => r.expiry_timestamp - now < 86400);
    const more = rows.length > S.n && btn(`Show more: ${S.n} of ${rows.length} shown`, () => { S.n += PAGE; redraw(); }, true);
    const tbl = rows.length || S.extra ? h('div', { class: 'scroll' }, h('table', { class: 'list' }, h('thead', {}, h('tr', {}, ['Transfer', 'Tier', 'State', 'Created', S.show === 'ended' ? 'Ended' : 'Ends', ''].map((c) => h('th', { scope: 'col' }, c || h('span', { class: 'hush' }, 'Actions'))))),
      h('tbody', {}, S.extra && extra(S.extra), rows.slice(0, S.n).map(row)))) : h('p', { class: 'empty' }, S.show === 'live' ? 'Nothing is live.' : 'Nothing here.');
    return h('div', { class: 'split' }, h('div', { class: 'panel' }, tbl, more && h('div', { class: 'gap' }, more)), h('div', { class: 'side-figs' }, h('div', { class: 'figs2' }, [
      fig('Live', num(alive.length), S.rows.length >= 200 ? 'In the newest 200' : null), fig('Uploading now', num(alive.filter((r) => r.upload_complete === false).length)), fig('Ending in 24 h', num(soon.length)), closed()])));
  });
  // From the register, asked for on its own: it may fail without the list.
  const month = (t) => new Date(t * 1000).toISOString().slice(0, 7);
  const closed = () => {
    const box = fig('Closed by a case', '–', 'This month');
    load('/admin/reports/register').then((r) => {
      if (r.status === 200) box.querySelector('.v').textContent = num((r.data.rows ?? []).filter((c) => c.takedown_at && month(c.takedown_at) === month(nowS())).length);
    });
    return box;
  };

  async function find() {
    const text = input.value.trim();
    S.hit = S.extra = null;
    msg.textContent = '';
    if (!text) return redraw();
    const uuid = uuidIn(text);
    if (!uuid) { msg.textContent = /^[0-9a-f]{8}$/i.test(text) ? ONLY_8 : 'That is not a Share link or transfer ID. Nothing was looked up.'; return; }
    input.value = uuid;                                     // only the ID part, whatever came with it
    const r = S.rows.find((x) => x.uuid === uuid);
    if (r) {
      S.hit = uuid;
      if (!chosen().includes(r)) { S.show = 'all'; shows.pick('all'); }
      S.n = Math.max(S.n, Math.ceil((chosen().indexOf(r) + 1) / PAGE) * PAGE);
    } else {
      msg.textContent = 'Looking…';
      const a = await lookup(uuid);
      if (a.status !== 200) { msg.textContent = why(a.status); return; }
      msg.textContent = '';
      S.extra = { uuid, L: a.data };
    }
    await redraw();
    document.querySelector('table.list tr.on')?.scrollIntoView({ block: 'center' });
  }
  guard(input);                                             // a paste only fills the box; Find or Enter runs it
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') find(); });
  const shows = seg('Show', Object.entries(SHOW), S.show, (k) => { S.show = k; S.n = PAGE; S.extra = S.hit = null; redraw(); });
  return ['Transfers', [h('div', { class: 'inline' }, h('div', { class: 'grow' }, field('Find a transfer: paste its link or its ID', input)), btn('Find', find)), msg, h('div', { class: 'tabs gap' }, shows), list], 'Execution Dock'];
}
