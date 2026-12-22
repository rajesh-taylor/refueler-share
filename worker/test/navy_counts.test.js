// navy_counts.test.js — each count carries the right tier, once (Navy-Office-Design-1 · 22 Dec 2026).
// Driven through the real router; the made-up Analytics Engine just collects rows.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import worker from '../src/index.js';
import { finishDownload } from '../src/handlers/download.js';
import { makeSessionToken } from '../src/upload_session.js';
import { countTier } from '../src/tiers.js';
import { blindMessage } from '@cashu/cashu-ts';
import { bytesToHex } from '@noble/hashes/utils';
import { makeBucket, FULL } from './_r2_mock.js';
import { makeEnv, makeSupabase, seedClient, apiIssue, ctx, ORIGIN, ADMIN } from './helpers/api-fake.js';
import { transferRequest } from './helpers/transfer-request.js';

const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const NOW = Math.floor(Date.now() / 1000);
const B32 = 'A'.repeat(43);

let rows, sb, turnstile;
const env = (o = {}) => makeEnv({ AE: { writeDataPoint: (d) => rows.push(d) }, ...o });
const of = (endpoint) => rows.filter((r) => r.blobs[0] === endpoint).map((r) => [r.blobs[1], r.doubles[1]]);
beforeEach(() => {
  rows = []; sb = makeSupabase(); turnstile = true;
  vi.stubGlobal('fetch', async (url, opts) => String(url).includes('siteverify')
    ? new Response(JSON.stringify({ success: turnstile, hostname: 'gate.share.refueler.io', action: 'upload' }))
    : sb.fetchImpl(url, opts));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const blinded = () => blindMessage(crypto.getRandomValues(new Uint8Array(32))).B_.toHex(true);
const pass = (e, body) => worker.fetch(new Request(`${ORIGIN}/credential/issue`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.9' },
  body: JSON.stringify({ turnstile_token: crypto.randomUUID(), blinded_message: blinded(), ...body }),
}), e, ctx);

describe('upload passes', () => {
  it.each([['free', 'free'], ['citizen', 'citizen'], ['api', 'free'], ['constructor', 'free'], [undefined, 'free']])('asked for %s → counted as %s, one row', async (tier, counted) => {
    expect((await pass(env(), { tier })).status).toBe(200);
    expect(of('credential_issue')).toEqual([[counted, 200]]);
  });

  it('a refused pass is never a 200 row', async () => {
    turnstile = false;
    expect((await pass(env(), { tier: 'citizen' })).status).toBe(403);
    expect(of('credential_issue')).toEqual([['free', 403]]);
  });

  it('an API pass: one row says api, the request row says neither api nor a tier', async () => {
    const e = env(), client = await seedClient(sb);
    expect((await apiIssue(e, client)).res.status).toBe(200);
    expect(of('api_credential_issue').sort()).toEqual([['api', 200], ['timed', 200]]);
    expect(of('credential_issue')).toEqual([]);
  });

  it('our own test pass is on its own row', async () => {
    const res = await worker.fetch(new Request(`${ORIGIN}/admin/test-credential`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Key': ADMIN }, body: JSON.stringify({ blinded_message: blinded() }),
    }), env(), ctx);
    expect(res.status).toBe(200);
    expect(of('admin.testcred.issued')).toHaveLength(1);
    expect(of('credential_issue')).toEqual([]);
  });

  it('a pass whose signature is wrong leaves a row Health can count', async () => {
    const e = env();
    const issued = await (await pass(e, {})).json();
    const res = await worker.fetch(transferRequest(`${ORIGIN}/upload/initiate`, issued.uuid, { method: 'POST', headers: {
      'X-Cashu-Credential': JSON.stringify({ id: issued.keyset_id, amount: 1, secret: bytesToHex(new Uint8Array(32)), C: issued.signed_point }),
      'X-Credential-Commitment': issued.commitment, 'X-Issued-Tier': 'free', 'X-Total-Chunks': '1', 'X-Total-Bytes': '5', 'X-Expiry-Timestamp': String(NOW + 3600),
    } }), e, ctx);
    expect(res.status).toBe(401);
    expect(rows.filter((r) => r.blobs[2] === 'credential_invalid')).toHaveLength(1);
  });
});

describe('uploads finished', () => {
  async function finish(manifest, { hashes = [B32, B32] } = {}) {
    const e = env({ BUCKET: makeBucket({
      [`${UUID}/manifest.json`]: { uploaded: NOW, body: JSON.stringify({ uuid: UUID, total_chunks: 2, upload_complete: false, expiry_timestamp: NOW + 86400, ...manifest }) },
      [`${UUID}/0000`]: { size: FULL, uploaded: NOW }, [`${UUID}/0001`]: { size: 10, uploaded: NOW },
    }) });
    const send = async () => worker.fetch(transferRequest(`${ORIGIN}/upload/finalise`, UUID, {
      method: 'POST', headers: { 'X-Upload-Session': await makeSessionToken(e, UUID, 2, NOW + 3600) }, body: JSON.stringify({ hashes, merkle_root: B32 }),
    }), e, ctx);
    return { res: await send(), send };
  }

  it.each([[{ tier: 'free' }, 'free'], [{ tier: 'citizen' }, 'citizen'], [{ tier: 'max' }, 'citizen'], [{ tier: 'api' }, 'api'], [{ tier: 'free', soak: true }, 'test']])('%j → %s', async (m, counted) => {
    const { res, send } = await finish(m);
    expect(res.status).toBe(200);
    expect(of('upload_finalise')).toEqual([[counted, 200]]);
    await send();                                             // sent twice: the second isn't a finish
    expect(of('upload_finalise').filter(([, s]) => s === 200)).toHaveLength(1);
  });

  it('a refused finish is not counted as one', async () => {
    expect((await finish({ tier: 'citizen' }, { hashes: [B32] })).res.status).toBe(400);
    expect(of('upload_finalise')).toEqual([['free', 400]]);
  });
});

describe('downloads', () => {
  const PARTS = 3;
  const setup = (manifest = {}) => env({ BUCKET: makeBucket({
    [`${UUID}/manifest.json`]: { uploaded: NOW, body: JSON.stringify({ uuid: UUID, tier: 'free', total_chunks: PARTS, upload_complete: true, expiry_timestamp: NOW + 86400, ...manifest }) },
    ...Object.fromEntries(Array.from({ length: PARTS }, (_, i) => [`${UUID}/000${i}`, { size: 4, uploaded: NOW, body: 'part' }])),
  }) });
  const part = (e, i, headers = {}) => worker.fetch(transferRequest(`${ORIGIN}/download`, UUID, { headers }, i), e, ctx);

  it.each([[{ tier: 'citizen' }, 'citizen'], [{ tier: 'free', soak: true }, 'test']])('%j: one start, one finish, whatever the order of the parts', async (m, counted) => {
    const e = setup(m);
    for (const i of [0, 2, 1]) expect((await part(e, i)).status).toBe(200);
    expect(of('download_tier')).toEqual([[counted, 200]]);
    expect(of('download_done')).toEqual([[counted, 200]]);
    expect(of('download')).toHaveLength(PARTS);
  });

  it('a partial or refused last part is not a finish', async () => {
    const e = setup({ upload_complete: false });
    expect((await part(e, 2)).status).toBe(425);
    const m = { total_chunks: PARTS, tier: 'free' };
    finishDownload(new Request(ORIGIN), e, ctx, UUID, 2, m, new Response('x', { status: 206 }));
    expect(of('download_done')).toEqual([]);
  });

  it('the download still works when counting fails', async () => {
    const e = setup();
    e.AE = { writeDataPoint() { throw new Error('down'); } };
    const res = await part(e, 2);
    expect(res.status).toBe(200);
    expect(await new Response(res.body ?? 'part').text()).toBeTruthy();
  });

  it('no row names the transfer', async () => {
    const e = setup();
    for (const i of [0, 1, 2]) await part(e, i);
    expect(JSON.stringify(rows)).not.toContain(UUID.slice(0, 8));
  });
});

it('countTier: soak first, old names folded, no manifest is Pro Bono', () => {
  expect(countTier({ tier: 'api', soak: true })).toBe('test');
  expect(countTier({ tier: 'creative' })).toBe('citizen');
  expect(countTier({ tier: 'free', soak: 'true' })).toBe('free');
  expect(countTier({})).toBe('free');
  expect(countTier(null)).toBe('free');
});
