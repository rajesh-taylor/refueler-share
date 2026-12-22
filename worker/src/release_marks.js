// release_marks.js — when each release of the app went out, for the Growth chart
// (Navy-Office-Design-1 · 22 Dec 2026).
//
// The hourly cron reads our own https://share.refueler.io/release.json and notes the version the
// first time it is seen. No call to GitHub. Releases before the first run are the fixed list below.

export const RELEASE_URL = 'https://share.refueler.io/release.json';
export const SEEN_KEY = 'releases:seen';
const MAX_BYTES = 256 * 1024;
const VERSION_RE = /^app-[0-9a-f]{10}$/;

// GitHub release times, UTC. Bring up to date on the day this first goes live, then leave alone.
export const PAST_RELEASES = Object.freeze([
  ['app-e34e532d24', '2026-10-16T23:38:34Z'], ['app-aa760e9fe4', '2026-10-17T11:10:32Z'], ['app-845e693cf2', '2026-10-17T11:55:09Z'],
  ['app-f2536dafb5', '2026-10-17T12:22:56Z'], ['app-e161794422', '2026-10-18T14:17:44Z'], ['app-b153fba0c3', '2026-10-21T17:02:40Z'],
  ['app-95760c141f', '2026-10-22T11:06:18Z'], ['app-17721e4116', '2026-10-22T11:26:37Z'], ['app-152359f0e8', '2026-10-22T11:38:52Z'],
  ['app-9fd1052ca6', '2026-10-24T16:30:14Z'], ['app-25ab437425', '2026-10-25T13:31:02Z'], ['app-028a5f8f13', '2026-10-28T18:46:33Z'],
  ['app-a90513857e', '2026-10-30T11:41:47Z'], ['app-649140b3cd', '2026-11-06T21:45:54Z'], ['app-b1e1f7d9fc', '2026-11-06T22:44:37Z'],
  ['app-21bd36840d', '2026-11-07T09:19:23Z'], ['app-0f8c6f5fab', '2026-11-09T10:20:18Z'], ['app-c6276540c1', '2026-12-02T15:28:16Z'],
  ['app-0e831f2241', '2026-12-04T00:19:33Z'], ['app-d0c93ecfae', '2026-12-10T00:46:23Z'], ['app-3bb14be6e0', '2026-12-10T01:10:53Z'],
].map(([version, at]) => Object.freeze({ version, t: Date.parse(at) / 1000 })));

async function readSeen(env) {
  const r = await env.STATUS_KV.get(SEEN_KEY, { type: 'json' });
  return (Array.isArray(r?.list) ? r.list : []).filter((x) => VERSION_RE.test(x?.version ?? '') && Number.isSafeInteger(x.t) && x.t > 0)
    .map(({ version, t }) => ({ version, t }));
}

/** Every release we know of, oldest first: [{ version, t }]. */
export async function listReleases(env) {
  const past = new Set(PAST_RELEASES.map((r) => r.version));
  let seen = [];
  try { seen = await readSeen(env); } catch { console.error('release_marks: list unreadable'); }
  return [...PAST_RELEASES, ...seen.filter((r) => !past.has(r.version))].sort((a, b) => a.t - b.t);
}

/** The hourly look. Notes a version once; anything it can't read is ignored. Never throws. */
export async function noteRelease(env, now = Math.floor(Date.now() / 1000)) {
  try {
    const res = await fetch(RELEASE_URL, { redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { 'Accept': 'application/json' } });
    if (res.status !== 200) { await res.body?.cancel().catch(() => {}); return null; }
    const text = await res.text();
    if (text.length > MAX_BYTES) return null;
    const version = JSON.parse(text)?.manifest?.version;
    if (typeof version !== 'string' || !VERSION_RE.test(version)) return null;
    if (PAST_RELEASES.some((r) => r.version === version)) return null;
    const seen = await readSeen(env);
    if (seen.some((r) => r.version === version)) return null;
    await env.STATUS_KV.put(SEEN_KEY, JSON.stringify({ v: 1, list: [...seen, { version, t: now }] }));
    return version;
  } catch (e) {
    console.error('release_marks: look failed:', e?.name ?? 'error');
    return null;
  }
}
