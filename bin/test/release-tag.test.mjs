// bin/test/release-tag.test.mjs — bin/lib/release-tag.mjs in scratch repos with throwaway keys.
// Signed-Commits-2 · 19 Dec 2026. Never touches a real app-* tag, a hardware key or the network:
// git's global config is replaced for this process, and "GitHub" is a bare repo in a temp folder.
// Run: node --test bin/test/*.test.mjs

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { plan, ensure, push, verifyTag, checkAll, tagMessage, sha256, signerNames, unsignedTags, SIGNERS } from '../lib/release-tag.mjs';

const dir = mkdtempSync(join(tmpdir(), 'release-tag-'));
const signers = join(dir, 'signers'), unsigned = join(dir, 'unsigned');
const quiet = () => {};
const SUMS = Buffer.from('the files of this release\n'), sums = sha256(SUMS);
const OTHER = Buffer.from('other files\n');
const PREV = 'aaaaaaaaaa';
const saved = { ...process.env };
let n = 0;

before(() => {
  for (const k of ['a', 'b', 'other']) execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', k, '-f', join(dir, k)]);
  const pub = (k) => readFileSync(join(dir, `${k}.pub`), 'utf8').split(' ').slice(0, 2).join(' ');
  writeFileSync(signers, `# test\nrefueler-key-a namespaces="git" ${pub('a')}\nrefueler-key-b namespaces="git" ${pub('b')}\n`);
  writeFileSync(unsigned, '# none\n');
  writeFileSync(join(dir, 'gitconfig'), '[user]\n\tname = t\n\temail = t@example.test\n[gpg]\n\tformat = ssh\n[init]\n\tdefaultBranch = main\n');
  process.env.GIT_CONFIG_GLOBAL = join(dir, 'gitconfig');
  process.env.GIT_CONFIG_NOSYSTEM = '1';
});
after(() => { Object.assign(process.env, saved); rmSync(dir, { recursive: true, force: true }); });

const g = (repo, ...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const key = (repo, k) => g(repo, 'config', 'user.signingkey', join(dir, k));

// A working copy with one pushed commit on main, its "GitHub", and that commit's tag name.
function scratch(k = 'a') {
  const at = join(dir, `s${++n}`), origin = join(at, 'origin.git'), repo = join(at, 'repo');
  mkdirSync(at);
  execFileSync('git', ['init', '-q', '--bare', origin]);
  execFileSync('git', ['init', '-q', repo]);
  g(repo, 'remote', 'add', 'origin', origin);
  key(repo, k);
  g(repo, 'commit', '-q', '--allow-empty', '-m', `one ${n}`);
  g(repo, 'push', '-q', '-u', 'origin', 'main');
  const commit = g(repo, 'rev-parse', 'HEAD');
  return { repo, origin, commit, tag: `app-${commit.slice(0, 10)}`, signers };
}
const sign = (s, over = {}) => g(s.repo, 'tag', '-s', over.tag ?? s.tag, over.commit ?? s.commit, '-m', over.message ?? tagMessage({ tag: s.tag, sums, prev: PREV }));
const release = (s, files = SUMS) => [{ tag: s.tag, sums: async () => files }];
const check = (s, releases, more = {}) => checkAll({ repo: s.repo, releases, signers, unsigned, ...more });

for (const k of ['a', 'b']) {
  test(`signed by ${k.toUpperCase()}: made, pushed, and green in the check`, async () => {
    const s = scratch(k);
    const made = ensure({ ...s, sums, prev: PREV, log: quiet });
    assert.equal(made.signer, `refueler-key-${k}`);
    assert.equal(made.prev, PREV);
    assert.equal(g(s.repo, 'ls-remote', 'origin', 'refs/tags/*'), '', 'signing pushes nothing');
    push({ ...s, sums });
    assert.match(g(s.repo, 'ls-remote', 'origin', 'refs/tags/*'), new RegExp(`${s.commit}\trefs/tags/${s.tag}\\^\\{\\}`), 'the remote tag peels to the commit');
    const r = await check(s, release(s), { expect: s.tag });
    assert.deepEqual(r.problems, []);
    assert.match(r.ok[0], new RegExp(`signed by refueler-key-${k}`));
  });
}

test('red: unsigned tags, plain and annotated', async () => {
  const plain = scratch(); g(plain.repo, 'tag', plain.tag);
  assert.match((await check(plain, release(plain))).problems[0], /not signed \(a plain tag\)/);
  const annotated = scratch(); g(annotated.repo, 'tag', '-a', annotated.tag, '-m', tagMessage({ tag: annotated.tag, sums, prev: PREV }));
  assert.match((await check(annotated, release(annotated))).problems[0], /not signed with an SSH key/);
});

test('red: signed by any other key, though git itself is told to trust it', async () => {
  const s = scratch('other');
  const trusts = join(dir, 'trusts-other');
  writeFileSync(trusts, `someone namespaces="git" ${readFileSync(join(dir, 'other.pub'), 'utf8')}`);
  g(s.repo, 'config', 'gpg.ssh.allowedSignersFile', trusts);
  sign(s);
  g(s.repo, 'verify-tag', s.tag);
  assert.match((await check(s, release(s))).problems[0], /not signed by an allowed key/);
  assert.throws(() => ensure({ ...scratch('other'), sums, log: quiet }), /not signed by an allowed key/);
});

test('red: a changed message under a real signature', () => {
  const s = scratch(); sign(s);
  const raw = execFileSync('git', ['-C', s.repo, 'cat-file', 'tag', s.tag], { encoding: 'utf8' }).replace(sums, sha256(OTHER));
  const object = execFileSync('git', ['-C', s.repo, 'hash-object', '-w', '-t', 'tag', '--stdin'], { input: raw, encoding: 'utf8' }).trim();
  g(s.repo, 'update-ref', `refs/tags/${s.tag}`, object);
  assert.throws(() => verifyTag({ ...s }), /not signed by an allowed key/);
});

test('red: wrong commit, a borrowed tag, a commit that is not on main', async () => {
  const s = scratch();
  g(s.repo, 'commit', '-q', '--allow-empty', '-m', 'two');
  const two = g(s.repo, 'rev-parse', 'HEAD');
  sign(s, { commit: two });
  assert.throws(() => verifyTag({ ...s, commit: null }), /not the one it is named after/);
  const t = scratch(); sign(t);
  g(t.repo, 'update-ref', 'refs/tags/app-0123456789', g(t.repo, 'rev-parse', `refs/tags/${t.tag}`));
  assert.throws(() => verifyTag({ ...t, tag: 'app-0123456789', commit: null }), /another tag's signature/);
  const off = { ...s, commit: two, tag: `app-${two.slice(0, 10)}` };   // signed, but never pushed to main
  g(s.repo, 'tag', '-d', s.tag);
  sign(off, { message: tagMessage({ tag: off.tag, sums, prev: PREV }) });
  assert.match((await check(off, release(off))).problems[0], /is not on main/);
});

test('red: the release holds other files than the tag signed for; a message without one hash', async () => {
  const s = scratch(); sign(s);
  assert.match((await check(s, release(s, OTHER))).problems[0], /signed for SHA256SUMS/);
  for (const message of ['Release', `${tagMessage({ tag: 'x', sums, prev: PREV })}sha256sums: ${sha256(OTHER)}\n`]) {
    const t = scratch(); sign(t, { message });
    assert.throws(() => verifyTag(t), /does not carry one SHA256SUMS hash/);
  }
});

test('red: a release without a signed tag, or the expected release missing', async () => {
  const s = scratch(); sign(s);
  assert.match((await check(s, [...release(s), { tag: 'v1', sums: async () => SUMS }])).problems[0], /v1: a published release without/);
  assert.match((await check(s, [], { expect: s.tag })).problems[0], /no published release/);
  assert.deepEqual((await check(s, [])).problems, [], 'pushed, not published yet: fine');
});

test('the old unsigned tags pass only on their own commit, and may not disappear', async () => {
  const s = scratch(), list = join(dir, 'old-list');
  g(s.repo, 'tag', s.tag);
  writeFileSync(list, `${s.tag} ${s.commit}\n`);
  assert.deepEqual((await check(s, release(s), { unsigned: list })).problems, []);
  g(s.repo, 'commit', '-q', '--allow-empty', '-m', 'two');
  g(s.repo, 'tag', '-f', s.tag);
  assert.match((await check(s, release(s), { unsigned: list })).problems[0], /must be on/);
  g(s.repo, 'tag', '-d', s.tag);
  assert.match((await check(s, [], { unsigned: list })).problems[0], /is missing/);
});

test('re-run after a failed ship: the local tag is reused without a new signature', () => {
  const s = scratch();
  assert.deepEqual(plan(s), { state: 'none', prev: '' });
  const first = ensure({ ...s, sums, prev: PREV, log: quiet });
  assert.deepEqual(plan(s), { state: 'local', prev: PREV }, 'the previous release comes from the tag');
  key(s.repo, 'no-such-key');   // signing would fail now
  const again = ensure({ ...s, sums, prev: PREV, log: quiet });
  assert.equal(again.reused, 'local');
  assert.equal(again.object, first.object);
});

test('re-run: a local tag for other files is thrown away and signed again', () => {
  const s = scratch();
  ensure({ ...s, sums: sha256(OTHER), prev: PREV, log: quiet });
  const t = ensure({ ...s, sums, prev: PREV, log: quiet });
  assert.equal(t.reused, null);
  assert.equal(t.sums, sums);
});

test('re-run: a tag already on GitHub is fetched and reused, never replaced', () => {
  const s = scratch();
  const first = ensure({ ...s, sums, prev: PREV, log: quiet });
  push({ ...s, sums });
  g(s.repo, 'tag', '-d', s.tag);
  key(s.repo, 'no-such-key');
  assert.deepEqual(plan(s), { state: 'remote', prev: PREV });
  const again = ensure({ ...s, sums, prev: PREV, log: quiet });
  assert.equal(again.reused, 'remote');
  assert.equal(push({ ...s, sums }).object, first.object);
  assert.throws(() => ensure({ ...s, sums: sha256(OTHER), log: quiet }), /signed for SHA256SUMS/);
});

test('re-run: an unsigned, wrongly signed or misplaced tag on GitHub stops the ship', () => {
  const plain = scratch(); g(plain.repo, 'tag', plain.tag); g(plain.repo, 'push', '-q', 'origin', plain.tag);
  assert.throws(() => plan(plain), /not signed/);
  const wrong = scratch('other'); sign(wrong); g(wrong.repo, 'push', '-q', 'origin', wrong.tag);
  assert.throws(() => plan(wrong), /not signed by an allowed key/);
  const moved = scratch(); g(moved.repo, 'commit', '-q', '--allow-empty', '-m', 'two');
  sign(moved, { commit: 'HEAD' }); g(moved.repo, 'push', '-q', 'origin', moved.tag);
  assert.throws(() => plan(moved), /is on commit/);
});

test('GitHub out of reach is an error, never "no tag"', () => {
  const s = scratch();
  g(s.repo, 'remote', 'set-url', 'origin', join(dir, 'gone.git'));
  assert.throws(() => plan(s));
});

test('no touch: it asks three times, then stops with no tag left', () => {
  const s = scratch('no-such-key'), asked = [];
  assert.throws(() => ensure({ ...s, sums, log: (l) => asked.push(l) }), /no signature after 3 tries/);
  assert.equal(asked.filter((l) => l.includes('TOUCH THE KEY')).length, 3);
  assert.equal(g(s.repo, 'tag', '-l'), '');
});

// Throwaway keys are plain ed25519. This one is a real hardware signature: 0351d45, a public commit
// on main signed by key A on 18 Dec 2026, checked against the list this repo ships. Skipped in a
// copy without the history; app-check.yml fetches it.
const REAL = '0351d456994cbe0fd0e64318989eb185f24d7dd6', HERE = fileURLToPath(new URL('../..', import.meta.url));
const hasReal = spawnSync('git', ['-C', HERE, 'cat-file', '-e', `${REAL}^{commit}`]).status === 0;
test('the real key list: A and B, and it accepts a hardware signature', { skip: !hasReal && 'no history here' }, () => {
  assert.deepEqual(signerNames(), ['refueler-key-a', 'refueler-key-b']);
  const r = spawnSync('git', ['-C', HERE, '-c', `gpg.ssh.allowedSignersFile=${SIGNERS}`, 'verify-commit', REAL], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /Good "git" signature for refueler-key-a with ED25519-SK/);
});

test('the list of old tags holds exactly the 21, each named after its commit', () => {
  const old = unsignedTags();
  assert.equal(old.size, 21);
  for (const [tag, commit] of old) assert.equal(tag, `app-${commit.slice(0, 10)}`);
});
