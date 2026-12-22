// bin/test/ship-protections.test.mjs — ship-app.sh's check_protections, run as it stands in the
// script against a stand-in `gh` (Share-Snags-4 · 22 Dec 2026). No network, no real repo.
// Run: node --test bin/test/*.test.mjs   (needs jq: on macOS and GitHub's runners already)

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'ship-protections-'));
const script = readFileSync(new URL('../ship-app.sh', import.meta.url), 'utf8');
const fn = /^check_protections\(\) \{\n[\s\S]*?\n\}\n/m.exec(script)?.[0];

before(() => {
  // gh api <path> --jq <filter> → the filter over <dir>/<path with _ for />.json
  writeFileSync(join(dir, 'gh'), `#!/bin/bash\nf="${dir}/$(echo "$2" | tr / _).json"\n[ -f "$f" ] || exit 1\nexec jq -r "$4" "$f"\n`, { mode: 0o755 });
  writeFileSync(join(dir, 'run.sh'), `set -euo pipefail\nREPO=o/r\ndie() { echo "DIED: $*"; exit 1; }\n${fn}check_protections\necho PASSED\n`);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const RULE = {
  id: 7, target: 'tag', enforcement: 'active',
  conditions: { ref_name: { include: ['refs/tags/app-*'], exclude: [] } },
  rules: [{ type: 'deletion' }, { type: 'update' }],
  bypass_actors: [], current_user_can_bypass: 'never',
};
function run(rule, immutable = { enabled: true }) {
  const put = (name, v) => writeFileSync(join(dir, `${name}.json`), JSON.stringify(v));
  put('repos_o_r_rulesets', [{ id: 1, target: 'branch', enforcement: 'active' }, { id: 7, target: rule.target, enforcement: rule.enforcement }]);
  put('repos_o_r_rulesets_7', rule);
  put('repos_o_r_immutable-releases', immutable);
  const r = spawnSync('bash', [join(dir, 'run.sh')], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}` } });
  return { ok: r.status === 0 && r.stdout.trim() === 'PASSED', out: r.stdout + r.stderr };
}
const without = (o, k) => { const c = structuredClone(o); delete c[k]; return c; };

test('the function is found in ship-app.sh, and jq is here', () => {
  assert.ok(fn);
  assert.equal(spawnSync('jq', ['--version']).status, 0);
});

test('app-* tags protected, nobody may bypass, releases immutable → passes', () => {
  const r = run(RULE);
  assert.ok(r.ok, r.out);
});

test('GitHub leaves the bypass list out → refused, not taken as "nobody"', () => {
  const r = run(without(RULE, 'bypass_actors'));
  assert.ok(!r.ok);
  assert.match(r.out, /DIED: .*can't see who may bypass it/);
});

for (const [name, rule] of [
  ['somebody may bypass', { ...RULE, bypass_actors: [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }] }],
  ['the bypass list is null', { ...RULE, bypass_actors: null }],
  ['the rule is switched off', { ...RULE, enforcement: 'disabled' }],
  ['tags can be moved', { ...RULE, rules: [{ type: 'deletion' }] }],
  ['tags can be deleted', { ...RULE, rules: [{ type: 'update' }] }],
  ['other tags, not app-*', { ...RULE, conditions: { ref_name: { include: ['refs/tags/v*'] } } }],
]) test(`${name} → refused`, () => { const r = run(rule); assert.ok(!r.ok && /DIED/.test(r.out), r.out); });

test('releases not immutable, or the setting unreadable → refused', () => {
  assert.match(run(RULE, { enabled: false }).out, /DIED: release immutability/);
  assert.match(run(RULE, {}).out, /DIED: release immutability/);
});
