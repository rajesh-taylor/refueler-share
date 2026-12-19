#!/usr/bin/env node
// bin/lib/release-tag.mjs — signed app-* release tags: make one, reuse one, push one, check them.
// Signed-Commits-2 · 19 Dec 2026. Node 22+, git and ssh-keygen; no dependencies.
//
// A release tag is an annotated tag signed by one of the two hardware keys in
// bin/lib/release-signers. Its message names the release, the SHA-256 of the release's SHA256SUMS
// file, and the previous release kept beside it, so one touch covers the source and the files.
// The signature is checked against those two keys by name, never GitHub's "Verified" label,
// which also covers GitHub's own signatures and any key added to the account.
//
// bin/ship-app.sh:
//   release-tag.mjs plan   --repo D --tag T --commit C            → "none" | "local <prev>" | "remote <prev>"
//   release-tag.mjs ensure --repo D --tag T --commit C --sums F --prev P     reuse the tag, or sign one
//   release-tag.mjs push   --repo D --tag T --commit C --sums F              push it, then check it there
// .github/workflows/release-tag-check.yml:
//   release-tag.mjs check  --repo D [--release T]     every app-* tag and every published release
//
// A tag on GitHub can be neither moved nor deleted (ruleset "Release tags"), so a re-run after a
// failed ship reuses it, and refuses if it isn't exactly right. A tag only on this Mac can be
// thrown away and signed again.

import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const SIGNERS = join(HERE, 'release-signers');
export const UNSIGNED = join(HERE, 'unsigned-release-tags.txt');
const GITHUB = 'https://github.com', API = 'https://api.github.com';
const SLUG = 'rajesh-taylor/refueler-share';
const TAG = /^app-([0-9a-f]{10})$/;

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const git = (repo, args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const tryGit = (repo, args) => { try { return git(repo, args).trim(); } catch { return ''; } };
const lines = (file) => readFileSync(file, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

export const signerNames = (file = SIGNERS) => lines(file).map((l) => l.split(/\s+/)[0]);

export function unsignedTags(file = UNSIGNED) {
  return new Map(lines(file).map((l) => l.split(/\s+/)));
}

export function tagMessage({ tag, sums, prev }) {
  return `Release ${tag} of https://share.refueler.io\n\nsha256sums: ${sums}\nprevious: ${prev || 'none'}\n`;
}

// One "name: value" line of the signed message, and only one.
function field(body, name) {
  const all = body.split('\n').filter((l) => l.startsWith(`${name}:`));
  return all.length === 1 ? all[0].slice(name.length + 1).trim() : null;
}

// Everything the tag itself can tell us. Throws with the reason unless refs/tags/<tag> in `repo`
// is signed by an allowed key, names itself, and sits on the commit its name is made from.
export function verifyTag({ repo, tag, commit = null, sums = null, signers = SIGNERS }) {
  const bad = (why) => { throw new Error(`${tag}: ${why}`); };
  const m = TAG.exec(tag);
  if (!m) bad('not a release tag name (app- and 10 hex characters)');
  const ref = `refs/tags/${tag}`;
  const type = tryGit(repo, ['cat-file', '-t', ref]);
  if (!type) bad('no such tag here');
  if (type !== 'tag') bad('not signed (a plain tag)');
  const raw = git(repo, ['cat-file', 'tag', ref]);
  const head = raw.slice(0, raw.indexOf('\n\n')), rest = raw.slice(raw.indexOf('\n\n') + 2);
  const h = (k) => head.split('\n').filter((l) => l.startsWith(`${k} `)).map((l) => l.slice(k.length + 1));
  if (h('type')[0] !== 'commit') bad('does not point at a commit');
  if (h('tag')[0] !== tag) bad(`holds another tag's signature (${h('tag')[0]})`);
  const at = rest.indexOf('-----BEGIN SSH SIGNATURE-----');
  if (at < 0) bad('not signed with an SSH key');
  const v = spawnSync('git', ['-C', repo, '-c', `gpg.ssh.allowedSignersFile=${signers}`, 'verify-tag', '--raw', ref], { encoding: 'utf8' });
  const who = /^Good "git" signature for (\S+) with /m.exec(`${v.stdout}${v.stderr}`)?.[1];
  if (v.status !== 0 || !signerNames(signers).includes(who)) bad('not signed by an allowed key (bin/lib/release-signers)');
  const on = h('object')[0];
  if (on.slice(0, 10) !== m[1]) bad(`is on commit ${on}, not the one it is named after`);
  if (commit && on !== commit) bad(`is on commit ${on}, not ${commit}`);
  const body = rest.slice(0, at), tagSums = field(body, 'sha256sums'), prev = field(body, 'previous');
  if (!/^[0-9a-f]{64}$/.test(tagSums ?? '')) bad('its message does not carry one SHA256SUMS hash');
  if (!/^(none|[0-9a-f]{10})$/.test(prev ?? '')) bad('its message does not name one previous release');
  if (sums && tagSums !== sums) bad(`signed for SHA256SUMS ${tagSums}, but the file is ${sums}`);
  return { tag, signer: who, commit: on, sums: tagSums, prev: prev === 'none' ? '' : prev, object: git(repo, ['rev-parse', ref]).trim() };
}

function remoteObject(repo, tag) {
  // Not tryGit: "GitHub didn't answer" must never read as "there is no tag".
  return git(repo, ['ls-remote', 'origin', `refs/tags/${tag}`]).split('\t')[0].trim();
}

// Before the build: is there a tag from an earlier, failed ship of this commit?
export function plan({ repo, tag, commit, signers = SIGNERS }) {
  if (remoteObject(repo, tag)) {
    git(repo, ['fetch', '--quiet', '--no-tags', '--force', 'origin', `refs/tags/${tag}:refs/tags/${tag}`]);
    return { state: 'remote', prev: verifyTag({ repo, tag, commit, signers }).prev };   // throws: stop the ship
  }
  if (!tryGit(repo, ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}`])) return { state: 'none', prev: '' };
  try {
    return { state: 'local', prev: verifyTag({ repo, tag, commit, signers }).prev };
  } catch {
    git(repo, ['tag', '-d', tag]);   // never left this Mac
    return { state: 'none', prev: '' };
  }
}

const say = (s) => process.stderr.write(`${s}\n`);

// After the build: reuse a good tag, or sign one. Nothing leaves this Mac.
export function ensure({ repo, tag, commit, sums, prev = '', signers = SIGNERS, tries = 3, log = say }) {
  const p = plan({ repo, tag, commit, signers });
  if (p.state === 'remote') return { ...verifyTag({ repo, tag, commit, sums, signers }), reused: 'remote' };
  if (p.state === 'local') {
    try { return { ...verifyTag({ repo, tag, commit, sums, signers }), reused: 'local' }; }
    catch { git(repo, ['tag', '-d', tag]); }
  }
  for (let i = 1; i <= tries; i++) {
    log(`\x07\n  ┌──────────────────────────────────────────────┐\n  │  TOUCH THE KEY NOW, while its light flashes  │\n  └──────────────────────────────────────────────┘\n  signing ${tag}${i > 1 ? ` (try ${i} of ${tries})` : ''}`);
    const r = spawnSync('git', ['-C', repo, 'tag', '-s', tag, commit, '-m', tagMessage({ tag, sums, prev })], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (r.status === 0) break;
    log(`  … not signed: ${r.stderr.trim().split('\n')[0]}`);
    if (i === tries) throw new Error(`${tag}: no signature after ${tries} tries (is key A plugged in?)`);
  }
  try { return { ...verifyTag({ repo, tag, commit, sums, signers }), reused: null }; }
  catch (e) { git(repo, ['tag', '-d', tag]); throw e; }
}

// Last step before publishing: the tag goes to GitHub, for good.
export function push({ repo, tag, commit, sums, signers = SIGNERS }) {
  const t = verifyTag({ repo, tag, commit, sums, signers });
  if (!remoteObject(repo, tag)) git(repo, ['push', '--quiet', 'origin', `refs/tags/${tag}:refs/tags/${tag}`]);
  const there = remoteObject(repo, tag);
  if (there !== t.object) throw new Error(`${tag}: GitHub holds ${there || 'no tag'}, not the one signed here (${t.object})`);
  return t;
}

// Every app-* tag in `repo` and every published release. `releases`: [{ tag, sums() → Buffer }].
export async function checkAll({ repo, releases, expect = null, main = 'origin/main', signers = SIGNERS, unsigned = UNSIGNED }) {
  const problems = [], ok = [], old = unsignedTags(unsigned), published = new Map(releases.map((r) => [r.tag, r]));
  const here = git(repo, ['for-each-ref', 'refs/tags/app-*', '--format=%(refname:strip=2)']).split('\n').filter(Boolean);
  for (const [tag, commit] of old) {
    const obj = tryGit(repo, ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}`]);
    if (obj !== commit) problems.push(`${tag}: an old tag, must be on ${commit}, is ${obj ? `on ${obj}` : 'missing'}`);
  }
  for (const tag of here.filter((t) => !old.has(t))) {
    try {
      const rel = published.get(tag);
      const t = verifyTag({ repo, tag, sums: rel ? sha256(await rel.sums()) : null, signers });
      if (spawnSync('git', ['-C', repo, 'merge-base', '--is-ancestor', t.commit, main]).status !== 0) throw new Error(`${tag}: commit ${t.commit} is not on main`);
      ok.push(`${tag}: signed by ${t.signer}, commit ${t.commit}, ${rel ? 'its SHA256SUMS matches' : 'no published release yet'}`);
    } catch (e) { problems.push(e.message); }
  }
  for (const tag of published.keys()) if (!here.includes(tag)) problems.push(`${tag}: a published release without an app-* tag here`);
  if (expect && !published.has(expect)) problems.push(`${expect}: no published release of that name`);
  return { ok, problems, old: old.size };
}

// Published releases from GitHub. Needs no rights: everything read here is public.
async function githubReleases(slug) {
  const auth = process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
  const get = async (url, headers) => {
    let why;
    for (let i = 0; i < 3; i++) {
      if (i) await new Promise((r) => setTimeout(r, 3000 * i));
      try {
        const r = await fetch(url, { headers, signal: AbortSignal.timeout(30000) });
        if (r.ok) return Buffer.from(await r.arrayBuffer());
        why = `HTTP ${r.status}`;
        if (r.status === 404) break;
      } catch (e) { why = e.message; }
    }
    throw new Error(`could not fetch ${url}: ${why}`);
  };
  const out = [];
  for (let page = 1; ; page++) {
    const list = JSON.parse(await get(`${API}/repos/${slug}/releases?per_page=100&page=${page}`, { accept: 'application/vnd.github+json', ...auth }));
    for (const r of list) if (!r.draft) out.push({ tag: r.tag_name, sums: () => get(`${GITHUB}/${slug}/releases/download/${encodeURIComponent(r.tag_name)}/SHA256SUMS`, {}) });
    if (list.length < 100) return out;
  }
}

async function main([cmd, ...argv]) {
  const a = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!/^--(repo|tag|commit|sums|prev|release)$/.test(argv[i]) || argv[i + 1] === undefined) throw new Error(`unknown or incomplete argument: ${argv[i]}`);
    a[argv[i].slice(2)] = argv[i + 1];
  }
  const need = (...ks) => { for (const k of ks) if (!a[k]) throw new Error(`${cmd} needs --${k}`); };
  if (cmd === 'plan') {
    need('repo', 'tag', 'commit');
    const p = plan(a);
    console.log(p.state === 'none' ? 'none' : `${p.state} ${p.prev || 'none'}`);
  } else if (cmd === 'ensure' || cmd === 'push') {
    need('repo', 'tag', 'commit', 'sums');
    const o = { ...a, sums: sha256(readFileSync(a.sums)) };
    if (cmd === 'push') { const t = push(o); console.log(`  ✓ ${t.tag} on GitHub, signed by ${t.signer}`); return; }
    const t = ensure(o);
    console.log(`  ✓ ${t.tag} signed by ${t.signer}${t.reused ? ` (from an earlier ship, ${t.reused === 'remote' ? 'already on GitHub' : 'still only on this Mac'})` : ''}, with the hash of SHA256SUMS`);
  } else if (cmd === 'check') {
    need('repo');
    const r = await checkAll({ repo: a.repo, releases: await githubReleases(SLUG), expect: a.release || null });
    for (const l of r.ok) console.log(`  ✓ ${l}`);
    console.log(`  · ${r.old} tags from before signing (bin/lib/unsigned-release-tags.txt), each held to its commit`);
    for (const l of r.problems) console.error(`  ✗ ${l}`);
    if (r.problems.length) { console.error(`\n✗ RED — ${r.problems.length} problem(s) with the release tags`); process.exitCode = 1; }
    else console.log('\n✓ every release tag is signed by an allowed key, on its own commit, for its own files');
  } else throw new Error('usage: release-tag.mjs plan|ensure|push|check (see the header)');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e) => { console.error(`✗ ${(e.stderr?.trim?.() || e.message)}`); process.exitCode = 1; });
}
