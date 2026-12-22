// charts.js — Navy Office's charts (Navy-Office-Design-1 · 22 Dec 2026; chosen in Navy-Office-Design-Opus).
// Drawn at real pixel size and redrawn when the box changes. Lines differ by dash and weight as well
// as colour. null = not known: a line stops there, it never falls to zero.

import { h, s, day, clock, when, weekday, gbp, num } from './dom.js';

const U = (t) => new Date(t * 1000);
function ticks(lo, hi, want = 4) {
  const raw = (hi - lo) / want || 1, m = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max((m >= 10 ? [1, 2, 2.5, 5, 10] : [1, 2, 5, 10]).find((x) => x * m >= raw) * m, 1), out = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step * 0.999; v += step) out.push(v);
  return out;
}
// Right-hand axis on the same gridlines as the left one: as many steps, a round step of its own.
function rightTicks(lo, hi, steps) {
  const span = Math.max(hi - lo, 1), m = 10 ** Math.floor(Math.log10(span / steps));
  for (const k of [1, 2, 2.5, 5, 10, 20, 25, 50]) { const st = k * m, a = Math.floor(lo / st) * st; if (a + st * steps >= hi) return Array.from({ length: steps + 1 }, (_, i) => a + i * st); }
}
const kgbp = (v) => `£${(v / 1000).toLocaleString('en-GB', { maximumFractionDigits: 1 })}k`;

export const sample = (cls) => s('svg', { viewBox: '0 0 26 12', 'aria-hidden': 'true' }, s('line', { x1: 1, x2: 25, y1: 6, y2: 6, class: `ln ${cls}` }));
export const square = (cls) => s('svg', { viewBox: '0 0 26 12', 'aria-hidden': 'true' }, s('rect', { x: 8, y: 1, width: 10, height: 10, rx: 2, class: cls }));
export const pennant = () => s('svg', { viewBox: '0 0 26 12', 'aria-hidden': 'true' }, s('line', { x1: 17, x2: 17, y1: 0, y2: 12, class: 'pole' }), s('path', { d: 'M17 0l-11 4l11 4z', class: 'penn' }));
export const releaseMark = () => s('svg', { viewBox: '0 0 26 12', 'aria-hidden': 'true' }, s('line', { x1: 13, x2: 13, y1: 2, y2: 11, class: 'rel' }));

function live(host, draw) {                     // draw(width) now and whenever the width changes
  let w = 0;
  const go = () => { const n = Math.floor(host.clientWidth); if (n && n !== w) { w = n; draw(n); } };
  new ResizeObserver(() => requestAnimationFrame(go)).observe(host);
  queueMicrotask(go);                            // before the first paint, so nothing flashes
}
// Labels at round moments (midnight, Mondays, the 1st and 15th), at least 58 px apart.
function xLabels(rows, step, x, right) {
  const n = rows.length, out = [];
  const every = Math.ceil((58 * n) / Math.max(1, right));
  const round = (t, i) => (step >= 604800 ? true : step === 3600 ? U(t).getUTCHours() % 4 === 0 : step < 86400 ? U(t).getUTCHours() === 0
    : n > 200 ? U(t).getUTCDate() === 1 : n > 40 ? [1, 15].includes(U(t).getUTCDate()) : n > 14 ? U(t).getUTCDay() === 1 : i % every === 0);
  let last = -99;
  rows.forEach((r, i) => { const px = x(i); if (round(r.t, i) && px - last >= 58 && px < right - 14) { out.push([px, step === 3600 ? clock(r.t) : step < 86400 ? `${weekday(r.t)} ${U(r.t).getUTCDate()}` : day(r.t)]); last = px; } });
  return out;
}

/** Axes, gridlines, crosshair and the box of figures: hover, tap or the arrow keys. */
function frame(host, W, H, { rows, step, pads, y, fmt, title, name, tip, low = 0 }) {
  const { l, r, t, b } = pads, bw = (W - l - r) / rows.length, x = (i) => l + (i + 0.5) * bw;
  const lo = y[0], hi = y.at(-1), Y = (v) => H - b - ((v - lo) / (hi - lo)) * (H - t - b);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', tabindex: 0, 'aria-label': `${name} Use the arrow keys to read each point.` });
  svg.append(...y.flatMap((v, k) => [s('line', { x1: l, x2: W - r, y1: Y(v), y2: Y(v), class: k ? 'grid' : 'base' }), s('text', { x: l - 9, y: Y(v) + 4, 'text-anchor': 'end' }, fmt(v))]));
  svg.append(...xLabels(rows, step, x, W - r).flatMap(([px, txt]) => [s('line', { x1: px, x2: px, y1: t, y2: H - b, class: 'grid' }), s('text', { x: px, y: H - b + 18 + low, 'text-anchor': 'middle' }, txt)]));
  svg.append(s('text', { x: 0, y: 12, class: 't' }, title));
  const line = s('line', { y1: t, y2: H - b, class: 'cross', visibility: 'hidden' });
  const box = h('div', { class: 'tip', hidden: true, 'aria-live': 'polite' });
  let at = null;
  const set = (i) => {
    at = i;
    line.setAttribute('visibility', i === null ? 'hidden' : 'visible');
    box.hidden = i === null;
    if (i === null) return;
    line.setAttribute('x1', x(i)); line.setAttribute('x2', x(i));
    box.replaceChildren(...tip(i));
    const bx = box.offsetWidth, w = host.clientWidth, px = x(i) * (w / W), left = px + 14 + bx > w ? Math.max(0, px - bx - 14) : px + 14;
    box.style.setProperty('left', `${left}px`); box.style.setProperty('top', `${t}px`);   // CSSOM: allowed by the CSP, style="" isn't
  };
  const near = (e) => { const p = svg.getBoundingClientRect(); return Math.max(0, Math.min(rows.length - 1, Math.floor(((e.clientX - p.left) * (W / p.width) - l) / bw))); };
  svg.addEventListener('pointermove', (e) => set(near(e)));
  svg.addEventListener('pointerdown', (e) => set(near(e)));
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') set(null); });
  svg.addEventListener('blur', () => set(null));
  svg.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return set(null);
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!d) return;
    e.preventDefault();
    set(at === null ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, at + d)));
  });
  host.replaceChildren(svg, box);
  return { svg, x, Y, line };
}
/** One line, broken wherever a value isn't known. A point with nothing either side is a dot. */
function drawLine(svg, vals, x, Y, cls, dot) {
  let run = [];
  const end = () => {
    if (run.length > 1) for (const c of [cls].flat()) svg.append(s('polyline', { class: `ln ${c}`, points: run.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ') }));
    if (dot && run.length === 1) svg.append(s('circle', { cx: run[0][0], cy: run[0][1], r: 3, class: dot }));
    run = [];
  };
  vals.forEach((v, i) => { if (Number.isFinite(v)) run.push([x(i), Y(v)]); else end(); });
  end();
}
const tipRow = (mark, label, val) => h('div', { class: 'r' }, mark, h('span', {}, label), h('b', {}, val));
const tipHead = (t) => h('div', { class: 'w' }, t);

export const SERIES = [['Pro Bono', 1], ['Citizen', 2], ['API', 3]];
/** rows: { t, p, btc, run: [free, citizen, api] }. The running total on the left, Bitcoin on the right. */
export function growthChart(host, { rows, step, H, flags = [], releases = [], btc = true, onFlag }) {
  live(host, (W) => {
    const priced = rows.filter((r) => Number.isFinite(r.btc)), has = btc && priced.length > 0, wide = W >= 620;
    const p = { l: 44, r: has ? 52 : wide ? 84 : 12, t: 28, b: 38 }, t0 = rows[0].t, last = rows.at(-1), title = 'Upload passes, running total';
    const y = ticks(0, Math.max(4, ...rows.map((r) => Math.max(...r.run))), 4);
    const place = (list, at) => list.map((r) => [Math.floor((at(r) - t0) / step), r]).filter(([i]) => i >= 0 && i < rows.length);
    const rel = place(releases, (r) => r.t), fl = place(flags, (f) => Date.parse(`${f.date}T12:00:00Z`) / 1000).sort((a, b) => a[0] - b[0]);
    const { svg, x, Y, line } = frame(host, W, H, { rows, step, pads: p, y, fmt: num, title, low: 12,
      name: `${title}. ${SERIES.map(([n], k) => `${n} ${num(last.run[k])}`).join(', ')}.${has ? ` Bitcoin ${gbp(priced.at(-1).btc)}, on the right-hand scale.` : ''}`,
      tip: (i) => {
        const r = rows[i], f = fl.filter(([k]) => k === i), q = rel.filter(([k]) => k === i);
        return [tipHead(when(r.t, step)), ...SERIES.map(([n, c], k) => tipRow(sample(`s${c}`), n, num(r.run[k]))),
          has && tipRow(sample('px'), 'Bitcoin', gbp(r.btc)), !r.p && tipHead('No count for this day'),
          (f.length || q.length) && h('div', { class: 'm' }, f.map(([, z]) => h('div', {}, z.label || z.note)), q.length > 0 && tipHead(q.length > 2 ? `${q.length} releases` : q.map(([, z]) => `Release ${z.version}`).join(', ')))].filter(Boolean);
      } });
    if (has) {
      const v = priced.map((r) => r.btc), yy = rightTicks(Math.min(...v), Math.max(...v), y.length - 1), top = yy.at(-1) - yy[0];
      const Y2 = (n) => H - p.b - ((n - yy[0]) / top) * (H - p.t - p.b);
      svg.append(...yy.map((n) => s('text', { x: W - p.r + 9, y: Y2(n) + 4 }, kgbp(n))), s('text', { x: W, y: 12, class: 't', 'text-anchor': 'end' }, 'Bitcoin'));
      drawLine(svg, rows.map((r) => r.btc), x, Y2, ['pxring', 'px'], 'dpx');
      svg.append(s('circle', { cx: x(rows.lastIndexOf(priced.at(-1))), cy: Y2(v.at(-1)), r: 4, class: 'dot dpx' }));
    }
    for (const k of [2, 1, 0]) drawLine(svg, rows.map((r) => r.run[k]), x, Y, `s${k + 1}`);
    const ends = SERIES.map(([name, c], k) => ({ name, c, y: Y(last.run[k]) })).sort((a, b) => a.y - b.y), xe = x(rows.length - 1);
    svg.append(...ends.map((o) => s('circle', { cx: xe, cy: o.y, r: 4.5, class: `dot d${o.c}` })));
    if (!has && wide) {
      for (let i = ends.length - 2; i >= 0; i--) ends[i].ly = Math.min(ends[i].y, (ends[i + 1].ly ?? ends[i + 1].y) - 16);
      svg.append(...ends.map((o) => s('text', { x: xe + 13, y: (o.ly ?? o.y) + 4, class: 'e' }, o.name)));
    }
    svg.append(...rel.map(([i]) => s('line', { x1: x(i), x2: x(i), y1: H - p.b + 5, y2: H - p.b + 13, class: 'rel' })));
    let px = -99, up = 0;
    for (const [i, f] of fl) {                     // flags close together climb, so each stays in reach
      const X = x(i), foot = Y(rows[i].run[0]);
      up = X - px < 26 ? up + 18 : 0; px = X;
      const top = Math.max(p.t + 2, foot - 26 - up);
      const g = s('g', { class: 'flag', 'data-flag': f.id }, s('line', { x1: X, x2: X, y1: foot, y2: top, class: 'pole' }), s('path', { d: `M${X} ${top}l-13 4.5l13 4.5z`, class: 'penn' }), s('rect', { x: X - 18, y: top - 6, width: 30, height: 34, class: 'hit' }));
      g.addEventListener('click', () => onFlag?.(f.id));
      g.addEventListener('pointerenter', () => onFlag?.(f.id, true));
      svg.append(g);
    }
    svg.append(line);
  });
}
/** Stacked columns, one per week. sets: [[key, label, class]] */
export function columns(host, { rows, sets, H = 214, title }) {
  live(host, (W) => {
    const y = ticks(0, Math.max(3, ...rows.map((r) => sets.reduce((a, [k]) => a + r[k], 0))), 3);
    const { svg, x, Y, line } = frame(host, W, H, { rows, step: 604800, pads: { l: 40, r: 10, t: 26, b: 26 }, y, fmt: num, title,
      name: `${title}. Last week: ${sets.map(([k, l]) => `${l} ${num(rows.at(-1)[k])}`).join(', ')}.`,
      tip: (i) => [tipHead(`Week to ${day(rows[i].t)}`), ...sets.map(([k, l, c]) => tipRow(square(c), l, num(rows[i][k])))] });
    const w = Math.min(22, ((W - 50) / rows.length) * 0.62);
    rows.forEach((r, i) => {
      let base = 0;
      sets.forEach(([k, , c], j) => {
        if (!r[k]) return;
        const y1 = Y(base), y2 = Y(base + r[k]);
        svg.append(s('rect', { x: x(i) - w / 2, y: y2 + (c === 'b2' ? 0.6 : 0), width: w, height: Math.max(1, y1 - y2 - (j ? 2 : 0)), rx: 2, class: c }));
        base += r[k];
      });
    });
    svg.append(line);
  });
}
/** One line with a unit: how long downloads take to start. */
export function timeLine(host, { rows, get, step, H = 430, title, label, unit, note }) {
  live(host, (W) => {
    const vals = rows.map(get), known = vals.filter(Number.isFinite), y = ticks(0, Math.max(100, ...known), 4);
    const { svg, x, Y, line } = frame(host, W, H, { rows, step, pads: { l: 52, r: 14, t: 28, b: 26 }, y, fmt: num, title, name: `${title}. Latest: ${known.length ? num(known.at(-1)) + unit : 'nothing yet'}.`,
      tip: (i) => [tipHead(when(rows[i].t, step)), tipRow(sample('s1'), label, Number.isFinite(vals[i]) ? num(vals[i]) + unit : 'none'), note && tipHead(note(rows[i]))].filter(Boolean) });
    drawLine(svg, vals, x, Y, 's1', 'd1');
    svg.append(line);
  });
}
/** Bars across, each with its words above it. rows: [[label, value, right-hand text]] */
export function bars(host, rows) {
  live(host, (W) => {
    const rh = 46, H = rows.length * rh, max = Math.max(...rows.map(([, v]) => v), 1e-9);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': rows.map(([l, , t]) => `${l}: ${t}`).join('. ') });
    rows.forEach(([l, v, t], i) => {
      const y = i * rh;
      svg.append(s('text', { x: 0, y: y + 14, class: 't' }, l), s('text', { x: W, y: y + 14, 'text-anchor': 'end' }, t),
        s('rect', { x: 0, y: y + 22, width: W, height: 8, rx: 2, class: 'track' }), s('rect', { x: 0, y: y + 22, width: v > 0 ? Math.max(2, (v / max) * W) : 0, height: 8, rx: 2, class: 'b1' }));
    });
    host.replaceChildren(svg);
  });
}
/** Thirty days at a glance, from zero. Fewer than two known days: nothing to draw. */
export function spark(vals) {
  const host = h('div', { class: 'chart spark' });
  live(host, (W) => {
    const H = 34, m = Math.max(...vals.filter(Number.isFinite), 1e-9), n = vals.length;
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, height: H, 'aria-hidden': 'true' }, s('line', { x1: 0, x2: W, y1: H - 1, y2: H - 1, class: 'grid' }));
    drawLine(svg, vals, (i) => 3 + (i * (W - 6)) / (n - 1), (v) => H - 4 - (v / m) * (H - 9), 's1', 'd1');
    host.replaceChildren(svg);
  });
  return host;
}
