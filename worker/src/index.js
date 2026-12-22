/* eslint-disable no-undef, no-use-before-define */
import { verifyTurnstileToken } from './turnstile.js';
import { appTurnstileRule } from './app_turnstile.js';
import { issueBlindSignature, verifyProofV2, isBlindedPoint } from './nut00.js';
import { computeCommitment } from './commitment.js';
import { createManifest, isExpired, isInGracePeriod, isDownloadBlocked, requiresPassphrase, TIER_CAPS, CHARTERED_CAP_BYTES } from './manifest.js';
import { hashSecret, timingSafeEqual, issueDownloadToken, verifyDownloadToken } from './download_gate.js';
// verifyStripeWebhook, createCheckoutSession — imported by ./handlers/stripe_sub.js
import { checkRateLimit, getClientIp, rateLimitResponse } from './ratelimit.js';
import { checkTransferStatus, flipPendingDestruction, buildTombstone, isTidalPermitted, validateTidalHeaders, getTimestampState, buildTimestampPendingPatch, isTimestampEligible } from './manifest_tg.js';
import { handleConfirmTransfer } from './handlers/confirm_transfer.js';
import { handleExecutionDock, writeDockEntry } from './handlers/execution_dock.js';
import { handleAdminStorage } from './handlers/storage.js';                // B12-2: Storage & Billing
import { handleFinalise } from './handlers/finalise.js';                       // Share-Dash-2 fold
import { handleDownload } from './handlers/download.js';                       // Share-6-5a full extraction
import { handleClientErrorsLog, appendClientError, appendErrorNote, stripTransferId } from './handlers/client_errors_kv.js'; // Share-Dash-2, Error-Notes-1
import { handleApiStats } from './handlers/api_stats.js';                      // Share-Dash-2
import { handleNewsEvents } from './handlers/news_events.js';                  // Share-Dash-2
import { handleOrphanSweep } from './handlers/orphan_sweep.js';               // Share-6-6a
import { handlePatchMerkleRoot } from './handlers/patch_merkle_root.js';  // Share-6-6a
import { cleanStatus } from './status_shape.js';                                 // KV-Fix-1a
import { handleAdminStatus, handleAdminMetrics, handleAdminAeMetrics, handleAdminSnapshot, handleAdminKvStats } from './handlers/admin.js';
import { handleTestCredential } from './handlers/test_credential.js';                // Share-Admin-1
import { handleWlConfig, handleCfChallenge, wlHostnames } from './wl_config.js';
import { requireApiAuth, parseHmacCredentials } from './api_auth.js';
// KV-Fix-2: API keys + credit pools in Supabase (never KV)
import { getPool, spendCredits, refundCredits, StoreUnavailable } from './api_store.js';
import { handleAdminApiClientCreate, handleAdminApiClientRevoke, handleAdminQuotaProvision, handleAdminQuotaCancel, handleAdminStorageQuota } from './handlers/api_admin.js';
import { handleApiCapabilities }      from './handlers/api_capabilities.js';
import { handleAdminBtcRatePost, handleAdminBtcRateGet, refreshBtcRate } from './handlers/btc_rate.js';
import { handleGrowth }      from './handlers/growth.js';                    // Navy-Office-Design-1
import { handleAdminHealth } from './handlers/admin_health.js';              // Navy-Office-Design-1
import { refreshHours }      from './btc_hours.js';                          // Navy-Office-Design-1
import { saveDailyTotals }   from './daily_totals.js';                       // Navy-Office-Design-1
import { noteRelease }       from './release_marks.js';                      // Navy-Office-Design-1
import { handleWebhookRegister }        from './webhook_reg.js';
import { retryDeadLetterQueue } from './webhook_delivery.js';
import { sealCref, sealQref } from './seal.js';                                // API-Repair-1, B12-3
import { quotaRefFor, citizenQuotaRefFor, reserveQuota, releaseQuota, provisionQuota, quotaBand, CITIZEN_LIMIT_CHUNKS, DEFAULT_MAX_IN_FLIGHT } from './quota_store.js'; // B12-3, B12-4a-2
import { putManifestIfAbsent } from './latch.js';                               // B12-3: X6
import { makeSessionToken, verifySessionToken, sessionHash, sessionExpiry, hasUploadSessionKey, MAX_TRANSFER_CHUNKS } from './upload_session.js'; // B12-3
import { handleQuotaReconcile, runQuotaReconcile } from './handlers/quota_reconcile.js';                    // B12-3
import { handleNightlySweep, runNightlySweep } from './nightly_sweep.js';                                  // Tombstone-30
// SW5: acceptance + collection receipts
import { handleApiReceipt } from './receipts.js';
import { handleAuthPing, handleAuthPingOptions } from './auth_ping.js';
// SW5b: webhook status + hostname health cards
import { handleWebhookStatus }  from './handlers/webhook_status.js';
import { handleHostnameHealth } from './handlers/hostname_health.js';
// SW6: sandbox environment
import { handleSandboxActivate, handleSandboxReset, handleSandboxStatus, handleSandboxSpend, isSandboxRequest } from './sandbox.js';
// SW9: shared utilities extracted from index.js
import {
  UUID_RE, MANIFEST_SIZE_MAX,
  corsHeaders, safeGetManifest, supabaseFetch,
  json, err, isJsonObject, addCors, parseRange, requireAdmin, setAppOrigins, scrubUuids, transferUuid } from './utils.js';

import { TIERS, CITIZEN, isCharteredTier } from './tiers.js';
// Share-6-1: direct-to-R2 presigning + upload-session token + transfer cost
import { makePresigner, presignPutObject, signSessionToken, computeTransferCost, PRESIGN_EXPIRY } from './r2_presign.js';
import { CHUNK_SIZE, CHUNK_TAG_BYTES } from './sweep_rules.js';                // B12-1d: signed PUT sizes
import { checkTestCredential, TESTCRED_USED_PREFIX } from './testcred.js';    // KV-Fix-1b
// SW-MCP-W2: monthly credit allocation rules (pure; the atomic spend is SQL — KV-Fix-2)
import { applyQuotaSpend } from './quota.js';

import { handleStripeWebhook, handleCheckout } from './handlers/stripe_sub.js';
import { AUTH_PATHS, onAuthHost, routeAuth, authCors, requireSession, citizenTier } from './handlers/auth.js';
import { COOKIE_NAME, isAuthOrigin } from './auth.js';                             // B12-4a-2
import { sweepAuth } from './auth_store.js';
import { handleTimestampSubmit, handleTimestampSeal } from './handlers/timestamp.js';
import { handleDeleteTransfer, handleOwnerDelete }    from './handlers/delete_transfer.js';
import {
  handleReportsWhoami, handleReportsLookup, handleReportsRegister, handleReportsOpen, handleReportsUpdate,
  handleReportsExport, handleReportsExportTraining, handleReportsDeleteTraining, handleReportsTakedown,
} from './handlers/reports.js';                                                     // OSA-Tools-1
import { adminGate, onAdminHost, stripCors } from './admin_host.js';                  // H6a
import { count, webhookOutcome, recordSweep, countingBucket, runOpsCheck } from './ops.js'; // Ops-Alerts-1


// UUID_RE, corsHeaders — imported from ./utils.js

// ─────────────────────────────────────────────────────────────────────────────
// Analytics Engine
// Dataset: share_events (bound as AE in wrangler.toml)
//
// Schema (one data point per request):
//   blobs:   [endpoint, tier, error_message, http_protocol]
//   doubles: [latency_ms, status_code, chunk_index, total_chunks, total_bytes]
//            (total_bytes always 0 since Share-Size-1 — the size is not stored)
//   indexes: [endpoint]   <- enables fast GROUP BY in AE SQL
//
// blob4 (http_protocol): 'HTTP/3' | 'HTTP/2' | 'HTTP/1.1' | '' — from request.cf.httpProtocol.
// Populated on upload and credential_issue events (HQ1). Empty string on all other events.
// AE SQL: countIf(blob4='HTTP/3')/count() WHERE blob1='upload'
// ─────────────────────────────────────────────────────────────────────────────
function logEvent(env, {
  endpoint,
  tier         = 'free',
  status       = 200,
  latency      = 0,
  chunkIndex   = -1,
  totalChunks  = 0,
  totalBytes   = 0,
  errorMsg     = '',
  httpProtocol = '',
}) {
  if (!env.AE) return;
  try {
    env.AE.writeDataPoint({
      blobs:   [endpoint, tier, scrubUuids(errorMsg), httpProtocol],
      doubles: [latency, status, chunkIndex, totalChunks, totalBytes],
      indexes: [endpoint],
    });
  } catch (e) {
    console.error('AE write failed:', e);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Router
//
// UUID-Out-Of-Path-1 (21 Oct 2026): no transfer UUID in any path on the API.
// Cloudflare's sampled HTTP-request records keep client IP + host + path for at
// least 31 days; headers are not in them. Transfer routes are fixed paths and read
// the UUID from X-Transfer-UUID (transferUuid(), utils.js) and the part from X-Part.
//
// The old shapes (/meta/{uuid}, /download/{uuid}/{part} …) were served alongside
// for deploy 1 only and removed at deploy 2: they now fall to the 404.
// ─────────────────────────────────────────────────────────────────────────────

const worker = {
    async fetch(request, env, ctx) {
    setAppOrigins(env);   // X5-1: corsHeaders() allowlist from var APP_ORIGINS
    // B12-4a: auth routes have their own credentialed, exact-origin CORS and are
    // served on AUTH_API_HOST only (never workers.dev). They skip the public
    // OPTIONS/corsHeaders path, whose localhost echo must never meet credentials.
    if (AUTH_PATHS.has(new URL(request.url).pathname)) {
      if (!onAuthHost(request, env)) return new Response('Not found', { status: 404 });
      const t0a = performance.now();
      try {
        const res = await routeAuth(request, env, ctx);
        logEvent(env, { endpoint: 'auth', status: res.status, latency: performance.now() - t0a });
        return res;
      } catch {
        console.error('auth: unhandled error');
        logEvent(env, { endpoint: 'auth', status: 500, latency: performance.now() - t0a });
        return new Response(JSON.stringify({ error: 'Internal error' }), {
          status: 500, headers: { 'Content-Type': 'application/json', ...authCors(request, env) },
        });
      }
    }

    const url    = new URL(request.url);
    const path   = url.pathname;
    const t0     = performance.now();
    // The transfer this request names: X-Transfer-UUID only.
    const uuidOf = () => transferUuid(request);
    const noTransferId = (cors = corsHeaders(request)) =>
      withHeaders(json({ error: 'missing_transfer_id' }, 400), cors);

    if (request.method === 'OPTIONS') {
      // B12-4a-2: initiate's preflight may carry a Citizen's credentials.
      if (path === INITIATE_PATH) {
        return new Response(null, { status: 204, headers: initiateCors(request, env) });
      }
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    async function timed(endpoint, handler, logExtra = {}) {
      try {
        const response = await handler();
        const latency  = performance.now() - t0;
        logEvent(env, { endpoint, status: response.status, latency, ...logExtra });
        // Share-Dash-2: server-observed error log (KV, 90d). Fire-and-forget —
        // never blocks the response. Thrown errors are logged once in the outer
        // catch instead, so this covers only returned 4xx/5xx (no double-count).
        if (response.status >= 400) {
          ctx.waitUntil(appendClientError(env, {
            status: response.status, endpoint, path, method: request.method,
          }));
        }
        return response;
      } catch (e) {
        const latency = performance.now() - t0;
        logEvent(env, { endpoint, status: 500, latency, errorMsg: e?.message ?? 'unknown', ...logExtra });
        throw e;
      }
    }

    try {
      // SW1: CF for SaaS ownership challenge — must be first, no auth, no CORS needed
      if (request.method === 'GET' && path.startsWith('/.well-known/cf-custom-hostname-challenge/')) {
        const challengeResponse = handleCfChallenge(path);
        if (challengeResponse) return challengeResponse;
      }
      if (request.method === 'OPTIONS' && path === '/api/v1/auth/ping') return handleAuthPingOptions(request);
      if (request.method === 'GET'     && path === '/api/v1/auth/ping') return handleAuthPing(request, env);

      // SW1: white-label config discovery
      if (request.method === 'GET' && path === '/wl/config') {
        return timed('wl_config', () => Promise.resolve(handleWlConfig(request)).then(r => addCors(r, request)));
      }
      // Ops-Alerts-1: liveness for the GitHub Actions heartbeat. Touches nothing.
      if (request.method === 'GET' && path === '/health') {
        return new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json' } });
      }
      if (request.method === 'GET' && path === '/status') {
        return timed('status', () => handleStatus(request, env).then(r => addCors(r, request)));
      }

      if (request.method === 'POST' && path === '/admin/status') {
        return timed('admin_status', () => handleAdminStatus(request, env).then(r => addCors(r, request)));
      }
      // H6a: GET /status behind the admin key, so Navy Office only ever calls its own host.
      if (request.method === 'GET' && path === '/admin/status') {
        return timed('admin_status_get', async () =>
          addCors((await requireAdmin(request, env)) ?? await handleStatus(request, env), request));
      }

      // ── SW2a: API credential issuance — POST /api/v1/credential/issue ─────
      // HMAC-authenticated. Identity rail only until B7. Credits spent atomically
      // in Supabase (KV-Fix-2). Rate-limited under credential_issue bucket.
      if (request.method === 'POST' && path === '/api/v1/credential/issue') {
        const ip = getClientIp(request);
        const rl = await checkRateLimit(env, ip, 'credential_issue', 10, 60);
        if (rl.limited) {
          logEvent(env, { endpoint: 'api_credential_issue', tier: 'rate_limited', status: 429, latency: performance.now() - t0 });
          return rateLimitResponse(request, rl.resetAt, corsHeaders(request));
        }
        // 'timed', not a tier: the handler writes the one row that counts the pass (tier 'api').
        return timed('api_credential_issue', () => handleApiCredentialIssue(request, env).then(r => addCors(r, request)), { tier: 'timed' });
      }

            if (request.method === 'GET' && path === '/api/v1/capabilities') {
        const ip = getClientIp(request);
        const rl = await checkRateLimit(env, ip, 'api_capabilities', 30, 60);
        if (rl.limited) {
          logEvent(env, { endpoint: 'api_capabilities', tier: 'rate_limited', status: 429, latency: performance.now() - t0 });
          return rateLimitResponse(request, rl.resetAt, corsHeaders(request));
        }
        return timed('api_capabilities', () => handleApiCapabilities(request, env).then(r => addCors(r, request)));
      }
      // ── SW4: Webhook registration — POST / DELETE / GET /api/v1/webhook/register ─
      // HMAC-authenticated, API tier only. See webhook_reg.js for KV schema.
      if (path === '/api/v1/webhook/register' && ['POST', 'DELETE', 'GET'].includes(request.method)) {
        const ip = getClientIp(request);
        const rl = await checkRateLimit(env, ip, 'webhook_reg', 10, 60);
        if (rl.limited) {
          logEvent(env, { endpoint: 'webhook_reg', tier: 'rate_limited', status: 429, latency: performance.now() - t0 });
          return rateLimitResponse(request, rl.resetAt, corsHeaders(request));
        }
        return timed('webhook_reg', () => handleWebhookRegister(request, env).then(r => addCors(r, request)));
      }

      // ── SW5: Receipt pull — GET /api/v1/receipt/:type + X-Transfer-UUID ───
      // HMAC-authenticated (canonical v2 signs the UUID line); 404 unless the caller
      // owns the receipt (F4, API-Repair-1). Returns the stored { receipt, sig } from KV.
      // type: 'acceptance' | 'collection'
      // 7-day TTL — client can pull keepsake receipt at any time within TTL.
      // No re-computation: stored receipt is the canonical artefact.
      const receiptMatch = path.match(/^\/api\/v1\/receipt\/(acceptance|collection)$/);
      if (request.method === 'GET' && receiptMatch) {
        const ip = getClientIp(request);
        const rl = await checkRateLimit(env, ip, 'api_receipt', 30, 60);
        if (rl.limited) {
          logEvent(env, { endpoint: 'api_receipt', tier: 'rate_limited', status: 429, latency: performance.now() - t0 });
          return rateLimitResponse(request, rl.resetAt, corsHeaders(request));
        }
        const uuid = uuidOf();
        if (!uuid) return noTransferId();
        return timed('api_receipt', async () => {
          // HMAC auth — reuse requireApiAuth (reads rawBody; GET has no body)
          let client;
          try {
            ({ client } = await requireApiAuth(request, new ArrayBuffer(0), env));
          } catch (authErr) {
            if (authErr instanceof Response) return addCors(authErr, request);
            return addCors(err(500, 'Authentication error'), request);
          }
          const response = await handleApiReceipt(env, client, uuid, receiptMatch[1]);
          return addCors(response, request);
        });
      }

      // ── SW5b: Webhook status — GET /api/v1/webhooks/status ─────────────────
      // HMAC-authenticated. Returns registration state + DLQ depth for caller.
      if (request.method === 'GET' && path === '/api/v1/webhooks/status') {
        const ip = getClientIp(request);
        const rl = await checkRateLimit(env, ip, 'api_webhook_status', 20, 60);
        if (rl.limited) {
          logEvent(env, { endpoint: 'api_webhook_status', tier: 'rate_limited', status: 429, latency: performance.now() - t0 });
          return rateLimitResponse(request, rl.resetAt, corsHeaders(request));
        }
        return timed('api_webhook_status', () => handleWebhookStatus(request, env).then(r => addCors(r, request)));
      }

      // ── SW5b: Hostname health — GET /api/v1/hostname/health ─────────────────
      // HMAC-authenticated. Returns WL_CONFIGS entry for the caller's hostname.
      if (request.method === 'GET' && path === '/api/v1/hostname/health') {
        const ip = getClientIp(request);
        const rl = await checkRateLimit(env, ip, 'api_hostname_health', 20, 60);
        if (rl.limited) {
          logEvent(env, { endpoint: 'api_hostname_health', tier: 'rate_limited', status: 429, latency: performance.now() - t0 });
          return rateLimitResponse(request, rl.resetAt, corsHeaders(request));
        }
        return timed('api_hostname_health', () => handleHostnameHealth(request, env).then(r => addCors(r, request)));
      }

      // ── SW6: Sandbox endpoints ──────────────────────────────────────────────
      // Admin-key protected (activate, reset) under /api/v1/admin/sandbox/* since H6a,
      // so they live on the admin host. HMAC-authenticated (status, spend) stay public.
      // All responses carry X-Refueler-Sandbox: true.
      // Rate-limited under api_sandbox bucket — tighter than production to discourage
      // using the sandbox as a free tier with a different name.
      if (request.method === 'POST' && path === '/api/v1/admin/sandbox/activate') {
        const ip = getClientIp(request);
        const rl = await checkRateLimit(env, ip, 'api_sandbox', 5, 60);
        if (rl.limited) {
          logEvent(env, { endpoint: 'sandbox_activate', tier: 'rate_limited', status: 429, latency: performance.now() - t0 });
          return rateLimitResponse(request, rl.resetAt, corsHeaders(request));
        }
        return timed('sandbox_activate', () => handleSandboxActivate(request, env).then(r => addCors(r, request)));
      }

      if (request.method === 'POST' && path === '/api/v1/admin/sandbox/reset') {
        const ip = getClientIp(request);
        const rl = await checkRateLimit(env, ip, 'api_sandbox', 5, 60);
        if (rl.limited) {
          logEvent(env, { endpoint: 'sandbox_reset', tier: 'rate_limited', status: 429, latency: performance.now() - t0 });
          return rateLimitResponse(request, rl.resetAt, corsHeaders(request));
        }
        return timed('sandbox_reset', () => handleSandboxReset(request, env).then(r => addCors(r, request)));
      }

      if (request.method === 'GET' && path === '/api/v1/sandbox/status') {
        const ip = getClientIp(request);
        const rl = await checkRateLimit(env, ip, 'api_sandbox', 20, 60);
        if (rl.limited) {
          logEvent(env, { endpoint: 'sandbox_status', tier: 'rate_limited', status: 429, latency: performance.now() - t0 });
          return rateLimitResponse(request, rl.resetAt, corsHeaders(request));
        }
        return timed('sandbox_status', () => handleSandboxStatus(request, env).then(r => addCors(r, request)));
      }

      if (request.method === 'POST' && path === '/api/v1/sandbox/spend') {
        const ip = getClientIp(request);
        const rl = await checkRateLimit(env, ip, 'api_sandbox', 10, 60);
        if (rl.limited) {
          logEvent(env, { endpoint: 'sandbox_spend', tier: 'rate_limited', status: 429, latency: performance.now() - t0 });
          return rateLimitResponse(request, rl.resetAt, corsHeaders(request));
        }
        return timed('sandbox_spend', () => handleSandboxSpend(request, env).then(r => addCors(r, request)));
      }

      // Consumer credential issuance — POST /credential/issue
      // Turnstile-gated, anonymous, issues Cashu blind signature + UUID + commitment.
      // Resume path (body.resume === true) skips Turnstile, verifies R2 partial upload instead.
      if (request.method === 'POST' && path === '/credential/issue') {
        const ip = getClientIp(request);
        const rl = await checkRateLimit(env, ip, 'credential_issue', 10, 60);
        if (rl.limited) {
          logEvent(env, { endpoint: 'credential_issue', tier: 'rate_limited', status: 429, latency: performance.now() - t0 });
          return rateLimitResponse(request, rl.resetAt, corsHeaders(request));
        }
        // mark.tier is filled in once a pass is issued, so Citizen passes count as Citizen.
        const mark = { httpProtocol: request.cf?.httpProtocol ?? '' };
        return timed('credential_issue', () => handleCredentialIssue(request, env, mark).then(r => addCors(r, request)), mark);
      }

      // ── Share-6-6b: PUT /upload/:uuid/:chunk RETIRED ─────────────────────────
      // Legacy Worker-relay chunk path removed. All uploads use the direct-to-R2
      // presigned-URL path (/upload/:uuid/initiate → presigned PUT → /finalise).
      // Any client hitting this path is pre-6-2 and must re-upload.

      // ── Share-6-1: initiate direct-to-R2 upload — POST /upload/initiate ─────
      // Cashu verify+spend once here, size-cap
      // via resolvedTier, manifest create, first presigned-URL batch + session token.
      if (request.method === 'POST' && path === '/upload/initiate') {
        const ip = getClientIp(request);
        const rl = await checkRateLimit(env, ip, 'upload_initiate', 20, 60);
        if (rl.limited) {
          logEvent(env, { endpoint: 'upload_initiate', tier: 'rate_limited', status: 429, latency: performance.now() - t0 });
          return rateLimitResponse(request, rl.resetAt, initiateCors(request, env));
        }
        const uuid = uuidOf();
        if (!uuid) return noTransferId(initiateCors(request, env));
        return timed('upload_initiate', () => handleInitiate(request, env, ctx, uuid).then(r => withHeaders(r, initiateCors(request, env))), {
          httpProtocol: request.cf?.httpProtocol ?? '',
        });
      }

      // ── Share-6-1: next presigned-URL batch — POST /upload/urls ──────────────
      // Authed by the upload-session token (NOT by re-verifying/re-spending Cashu).
      if (request.method === 'POST' && path === '/upload/urls') {
        const ip = getClientIp(request);
        const rl = await checkRateLimit(env, ip, 'upload_urls', 60, 60);
        if (rl.limited) {
          logEvent(env, { endpoint: 'upload_urls', tier: 'rate_limited', status: 429, latency: performance.now() - t0 });
          return rateLimitResponse(request, rl.resetAt, corsHeaders(request));
        }
        const uuid = uuidOf();
        if (!uuid) return noTransferId();
        return timed('upload_urls', () => handleUploadUrls(request, env, uuid).then(r => addCors(r, request)));
      }

      // ── Share-6-3a: finalise direct-to-R2 upload — POST /upload/finalise ──────
      // Authed by the upload-session token (NOT a Cashu re-spend). HEAD completeness
      // check, write the {uuid}/hashes sidecar, set merkle_root + tree_algo +
      // upload_complete:true, then spend (delete) the session token.
      if (request.method === 'POST' && path === '/upload/finalise') {
        const ip = getClientIp(request);
        const rl = await checkRateLimit(env, ip, 'upload_finalise', 20, 60);
        if (rl.limited) {
          logEvent(env, { endpoint: 'upload_finalise', tier: 'rate_limited', status: 429, latency: performance.now() - t0 });
          return rateLimitResponse(request, rl.resetAt, corsHeaders(request));
        }
        const uuid = uuidOf();
        if (!uuid) return noTransferId();
        const mark = {};   // the finished upload's tier, for the counts
        return timed('upload_finalise', () => handleFinalise(request, env, uuid, ctx, mark).then(r => addCors(r, request)), mark);
      }

      // ── Password unlock — POST /unlock (was /auth/:uuid; /auth/* is sign-in's) ──
      // AE/log endpoint name stays 'auth' so the series carries on.
      if (request.method === 'POST' && path === '/unlock') {
        const uuid = uuidOf();
        if (!uuid) return noTransferId();
        // Rate limit layer 1: 5 requests / 60s per IP — password brute-force protection
        const ip   = getClientIp(request);
        const rlIp = await checkRateLimit(env, ip, 'auth', 5, 60);
        if (rlIp.limited) {
          logEvent(env, { endpoint: 'auth', tier: 'rate_limited', status: 429, latency: performance.now() - t0, errorMsg: 'rate_limit_ip' });
          return rateLimitResponse(request, rlIp.resetAt, corsHeaders(request));
        }
        // Rate limit layer 2: 10 requests / 60s per UUID — distributed brute-force protection.
        // An attacker rotating IPs still hits this ceiling per transfer.
        const rlUuid = await checkRateLimit(env, uuid, 'auth_uuid', 10, 60);
        if (rlUuid.limited) {
          logEvent(env, { endpoint: 'auth', tier: 'rate_limited', status: 429, latency: performance.now() - t0, errorMsg: 'rate_limit_uuid' });
          return rateLimitResponse(request, rlUuid.resetAt, corsHeaders(request));
        }
        return timed('auth', () => handleAuth(request, env, uuid).then(r => addCors(r, request)));
      }

      if (request.method === 'GET' && path === '/meta') {
        const uuid = uuidOf();
        if (!uuid) return noTransferId();
        return timed('meta', () => handleMeta(request, env, uuid).then(r => addCors(r, request)));
      }

      // GET /download + X-Transfer-UUID + X-Part: 0007 — every part shares one URL
      // (and so one cached preflight).
      if (request.method === 'GET' && path === '/download') {
        const uuid = uuidOf();
        if (!uuid) return noTransferId();
        const part = (request.headers.get('X-Part') ?? '').trim();
        if (!/^\d{4}$/.test(part)) return withHeaders(json({ error: 'missing_part' }, 400), corsHeaders(request));
        // Rate limit: 300 requests / 60s per IP — generous for legitimate chunked downloads
        // (250 GB max transfer at 1 MB chunks = 250 chunks), blocks flood attacks.
        const ip   = getClientIp(request);
        const rlDl = await checkRateLimit(env, ip, 'download', 300, 60);
        if (rlDl.limited) {
          logEvent(env, { endpoint: 'download', tier: 'rate_limited', status: 429, latency: performance.now() - t0, errorMsg: 'rate_limit_ip' });
          return rateLimitResponse(request, rlDl.resetAt, corsHeaders(request));
        }
        const chunkIndex = parseInt(part, 10);
        return timed('download', async () => {
          const response = await handleDownload(request, env, ctx, uuid, chunkIndex);
          return addCors(response, request);
        }, { chunkIndex });
      }

      if (request.method === 'DELETE' && path === '/transfer') {
        const uuid = uuidOf();
        if (!uuid) return noTransferId();
        // Rate limit: 30 requests / 60s per IP. Per IP only: a per-transfer limit would let anyone
        // holding the link stop the real recipient deleting or confirming.
        const rlDel = await checkRateLimit(env, getClientIp(request), 'delete_transfer', 30, 60);
        if (rlDel.limited) {
          logEvent(env, { endpoint: 'delete_transfer', tier: 'rate_limited', status: 429, latency: performance.now() - t0, errorMsg: 'rate_limit_ip' });
          return rateLimitResponse(request, rlDel.resetAt, corsHeaders(request));
        }
        return timed('delete_transfer', () => handleDeleteTransfer(request, env, uuid).then(r => addCors(r, request)));
      }

      if (request.method === 'POST' && path === '/confirm') {
        const uuid = uuidOf();
        if (!uuid) return noTransferId();
        // Rate limit: 30 requests / 60s per IP, its own count (see DELETE /transfer).
        const rlConfirm = await checkRateLimit(env, getClientIp(request), 'confirm_transfer', 30, 60);
        if (rlConfirm.limited) {
          logEvent(env, { endpoint: 'confirm_transfer', tier: 'rate_limited', status: 429, latency: performance.now() - t0, errorMsg: 'rate_limit_ip' });
          return rateLimitResponse(request, rlConfirm.resetAt, corsHeaders(request));
        }
        return timed('confirm_transfer', () => handleConfirmTransfer(request, env, ctx, uuid).then(r => addCors(r, request)));
      }

      if (request.method === 'POST' && path === '/timestamp/submit') {
        // Rate limit: 10 requests / 60s per IP — one per transfer; prevents calendar spam
        const tsTipIp = getClientIp(request);
        const tsTipRl = await checkRateLimit(env, tsTipIp, 'timestamp_submit', 10, 60);
        if (tsTipRl.limited) {
          logEvent(env, { endpoint: 'timestamp_submit', tier: 'rate_limited', status: 429, latency: performance.now() - t0 });
          return rateLimitResponse(request, tsTipRl.resetAt, corsHeaders(request));
        }
        return timed('timestamp_submit', () => handleTimestampSubmit(request, env, ctx).then(r => addCors(r, request)));
      }

      // TH-2: GET /timestamp/seal — fetch encrypted .ots blob for download-path offer
      if (request.method === 'GET' && path === '/timestamp/seal') {
        const uuid = uuidOf();
        if (!uuid) return noTransferId();
        return timed('timestamp_seal', () => handleTimestampSeal(request, env, uuid).then(r => addCors(r, request)));
      }

      if (request.method === 'POST' && path === '/webhook/stripe') {
        return timed('webhook_stripe', async () => {
          const res = await handleStripeWebhook(request, env);
          ctx.waitUntil(count(env, webhookOutcome(res.status)));   // Ops-Alerts-1
          return res;
        });
      }

      // KV-Fix-1a: Lightning create / status / webhook routes removed (dormant;
      // trusted KV `settled` state). B7 rebuilds on LNbits-verified settlement.

      // Plans-Stripe-1: courtesy throttle; the gate itself is Turnstile in handleCheckout.
      if (request.method === 'POST' && path === '/subscription/checkout') {
        const ip = getClientIp(request);
        const rl = await checkRateLimit(env, ip, 'subscription_checkout', 5, 600);
        if (rl.limited) {
          logEvent(env, { endpoint: 'subscription_checkout', tier: 'rate_limited', status: 429, latency: performance.now() - t0 });
          return rateLimitResponse(request, rl.resetAt, corsHeaders(request));
        }
        return timed('subscription_checkout', () => handleCheckout(request, env).then(r => addCors(r, request)));
      }

      // B12-4a task 0: both routes trusted an unproven email (subscriber lookup
      // for anyone; any subscriber's Stripe portal for anyone). Gone. The portal
      // returns at B12-6 as POST /billing/portal behind the S6 session.
      if ((request.method === 'GET'  && path === '/subscription/status') ||
          (request.method === 'POST' && path === '/subscription/portal')) {
        return err(410, 'Gone', request);
      }

      if (request.method === 'POST' && path === '/log/error') {
        return handleLogError(request, env, ctx).then(r => addCors(r, request));
      }

      if (request.method === 'GET' && path === '/admin/metrics') {
        return timed('admin_metrics', () => handleAdminMetrics(request, env).then(r => addCors(r, request)));
      }

      if (request.method === 'GET' && path === '/admin/ae-metrics') {
        return timed('admin_ae_metrics', () => handleAdminAeMetrics(request, env).then(r => addCors(r, request)));
      }

      if (request.method === 'GET' && path === '/admin/snapshot') {
        return timed('admin_snapshot', () => handleAdminSnapshot(request, env).then(r => addCors(r, request)));
      }

      if (request.method === 'GET' && path === '/admin/execution-dock') {
        return timed('admin_execution_dock', () => handleExecutionDock(request, env).then(r => addCors(r, request)));
      }

      // B12-2: Navy Office Storage & Billing — aggregates of what R2 holds now.
      if (request.method === 'GET' && path === '/admin/storage') {
        return timed('admin_storage', () => handleAdminStorage(request, env).then(r => addCors(r, request)));
      }

      // ── Share-Dash-2: Navy Office admin surfaces ──────────────────────────
      // Server-observed 4xx/5xx log (KV, 90d) — distinct from /log/error (AE).
      if (request.method === 'GET' && path === '/admin/client-errors-log') {
        return timed('admin_client_errors_log', () => handleClientErrorsLog(request, env).then(r => addCors(r, request)));
      }
      // API & MCP stats — active keys (KV) · requests by rail + attach (AE).
      if (request.method === 'GET' && path === '/admin/api-stats') {
        return timed('admin_api_stats', () => handleApiStats(request, env).then(r => addCors(r, request)));
      }
      // Growth-signal events — GET list / POST append.
      if (path === '/admin/news-events' && (request.method === 'GET' || request.method === 'POST')) {
        return timed('admin_news_events', () => handleNewsEvents(request, env).then(r => addCors(r, request)));
      }
      // Growth-signal events — PUT (edit) and DELETE by id.
      const newsIdMatch = path.match(/^\/admin\/news-events\/([A-Za-z0-9_-]+)$/);
      if (request.method === 'PUT' && newsIdMatch) {
        return timed('admin_news_events_edit', () => handleNewsEvents(request, env, newsIdMatch[1]).then(r => addCors(r, request)));
      }
      if (request.method === 'DELETE' && newsIdMatch) {
        return timed('admin_news_events_delete', () => handleNewsEvents(request, env, newsIdMatch[1]).then(r => addCors(r, request)));
      }

      // ── SW8: Hostname health — GET /admin/hostname-health ──────────────────
      // Admin-key gated. Returns latest hostname_health results from STATUS_KV.
      // Written by the daily cron at 03:00 UTC (checkHostnameHealth). Pull-only.
      if (request.method === 'GET' && path === '/admin/hostname-health') {
        return timed('admin_hostname_health', () => handleAdminHostnameHealth(request, env).then(r => addCors(r, request)));
      }
            // ── SW-MCP-W1: BTC reference rate admin panel ─────────────────────────
      if (request.method === 'POST' && path === '/admin/btc-rate') {
        return timed('admin_btc_rate_set', () => handleAdminBtcRatePost(request, env).then(r => addCors(r, request)));
      }
      if (request.method === 'GET' && path === '/admin/btc-rate') {
        return timed('admin_btc_rate_get', () => handleAdminBtcRateGet(request, env).then(r => addCors(r, request)));
      }

      // ── Navy-Office-Design-1: the Growth and Health pages ─────────────────────
      if (request.method === 'GET' && path === '/admin/growth') {
        return timed('admin_growth', () => handleGrowth(request, env).then(r => addCors(r, request)));
      }
      if (request.method === 'GET' && path === '/admin/health') {
        return timed('admin_health', () => handleAdminHealth(request, env).then(r => addCors(r, request)));
      }

      if (request.method === 'GET' && path === '/admin/kv-stats') {
        return timed('admin_kv_stats', () => handleAdminKvStats(request, env).then(r => addCors(r, request)));
      }

      // ── Share-6-1: R2 presign smoke test — POST /admin/r2-presign-test ────
      // X-Admin-Key gated. Presigns a single PutObject to the DEV bucket only
      // (never prod) so the presigner can be proven end-to-end without a full
      // Cashu credential flow. Remove after Share-6-6 cutover if desired.
      if (request.method === 'POST' && path === '/admin/r2-presign-test') {
        return timed('admin_r2_presign_test', () => handleAdminR2PresignTest(request, env).then(r => addCors(r, request)));
      }

      // ── SW-MCP-W2: Quota admin endpoints ──────────────────────────────────
      // Admin-key gated. Provision or cancel an API client's monthly quota record.
      // POST /api/v1/admin/quota/provision — write initial quota record at onboarding.
      // POST /api/v1/admin/quota/cancel    — cancel-at-period-end or immediate.
      if (request.method === 'POST' && path === '/api/v1/admin/quota/provision') {
        return timed('admin_quota_provision', () => handleAdminQuotaProvision(request, env).then(r => addCors(r, request)));
      }
      // ── B12-3: storage quota reconcile on demand (the cron runs it at 03:00) ─
      if (request.method === 'POST' && path === '/admin/quota-reconcile') {
        return timed('admin_quota_reconcile', () => handleQuotaReconcile(request, env).then(r => addCors(r, request)));
      }
      // ── Tombstone-30: the 03:33 nightly sweep on demand (dry run unless dry_run=false) ─
      if (request.method === 'POST' && path === '/admin/nightly-sweep') {
        return timed('admin_nightly_sweep', () => handleNightlySweep(request, env).then(r => addCors(r, request)));
      }
      if (request.method === 'POST' && path === '/api/v1/admin/storage-quota') {
        return timed('admin_storage_quota', () => handleAdminStorageQuota(request, env).then(r => addCors(r, request)));
      }
      if (request.method === 'POST' && path === '/api/v1/admin/quota/cancel') {
        return timed('admin_quota_cancel', () => handleAdminQuotaCancel(request, env).then(r => addCors(r, request)));
      }
      // ── KV-Fix-2: API client onboarding + revocation (Supabase) ───────────
      if (request.method === 'POST' && path === '/api/v1/admin/api-client') {
        return timed('admin_api_client_create', () => handleAdminApiClientCreate(request, env).then(r => addCors(r, request)));
      }
      if (request.method === 'POST' && path === '/api/v1/admin/api-client/revoke') {
        return timed('admin_api_client_revoke', () => handleAdminApiClientRevoke(request, env).then(r => addCors(r, request)));
      }

      // ── Share-6-6a: orphan-object audit — GET /admin/orphan-sweep ───────────
      // Admin-key gated, dry-run only. Pages all R2 objects, groups by UUID,
      // classifies complete / incomplete / stale / orphan_chunks / sidecar_only.
      // No deletion — report only. Deletion gate is Share-6-6b.
      if (request.method === 'GET' && path === '/admin/orphan-sweep') {
        return timed('admin_orphan_sweep', () => handleOrphanSweep(request, env).then(r => addCors(r, request)));
      }

      // ── Share-6-6a: patch stored merkle_root — POST /admin/patch-merkle-root ─
      // Admin-key gated. Reads {uuid}/hashes from R2, recomputes the correct root
      // (RFC 6962 0x00 leaf domain tag), patches {uuid}/manifest.json if wrong.
      if (request.method === 'POST' && path === '/admin/patch-merkle-root') {
        return timed('admin_patch_merkle_root', () => handlePatchMerkleRoot(request, env).then(r => addCors(r, request)));
      }

      // ── OSA-Tools-1: report route tools — /admin/reports/* ──────────────────
      // Admin key, or HELPER_KEY where allowed (requireRole in each handler).
      // Fixed paths; the transfer ID only in X-Transfer-UUID. 30 / 60 s per IP,
      // checked before the key so it also slows key guessing.
      const reportsHandler =
          request.method === 'GET'  && path === '/admin/reports/whoami'          ? handleReportsWhoami
        : request.method === 'GET'  && path === '/admin/reports/lookup'          ? handleReportsLookup
        : request.method === 'GET'  && path === '/admin/reports/register'        ? handleReportsRegister
        : request.method === 'POST' && path === '/admin/reports/open'            ? handleReportsOpen
        : request.method === 'POST' && path === '/admin/reports/update'          ? handleReportsUpdate
        : request.method === 'GET'  && path === '/admin/reports/export'          ? handleReportsExport
        : request.method === 'GET'  && path === '/admin/reports/export-training' ? handleReportsExportTraining
        : request.method === 'POST' && path === '/admin/reports/delete-training' ? handleReportsDeleteTraining
        : request.method === 'POST' && path === '/admin/reports/takedown'        ? handleReportsTakedown
        : null;
      if (reportsHandler) {
        const rl = await checkRateLimit(env, getClientIp(request), 'reports', 30, 60);
        if (rl.limited) return rateLimitResponse(request, rl.resetAt, corsHeaders(request));
        return timed('admin_reports', () => reportsHandler(request, env).then(r => addCors(r, request)));
      }

      // ── Share-Admin-1: test credential — POST /admin/test-credential ─────────
      // X-Admin-Key gated. Issues a blind-signed credential plus a MAC'd
      // X-Test-Credential (KV-Fix-1b, B12-SR S2) that lets /initiate skip the spend
      // ledger, capped at cap_chunks. Soak-test only.
      // Admin tooling never goes on a public host (X5-2: not on share.refueler.io either).
      if (request.method === 'POST' && path === '/admin/test-credential') {
        // KV-Fix-1b (S2.4): courtesy throttle — the admin key is the gate.
        const rl = await checkRateLimit(env, getClientIp(request), 'admin_test_credential', 10, 3600);
        if (rl.limited) return rateLimitResponse(request, rl.resetAt, corsHeaders(request));
        return timed('admin_test_credential', () => handleTestCredential(request, env).then(r => addCors(r, request)));
      }

      logEvent(env, { endpoint: 'unknown', status: 404, latency: performance.now() - t0 });
            // B12-2: no KV log entry — bot probes (/.env, /.git/config …) filled the
            // 500-entry log and burned KV writes. AE above still counts them.
            return new Response('Not found', { status: 404, headers: corsHeaders(request) });

    } catch (e) {
      const latency = performance.now() - t0;
      logEvent(env, { endpoint: 'unhandled', status: 500, latency, errorMsg: e?.message ?? 'unknown' });
      ctx.waitUntil(appendClientError(env, { status: 500, endpoint: 'unhandled', path, method: request.method, errorMsg: e?.message ?? 'unknown' }));
      console.error('Worker error:', e);
      return new Response(JSON.stringify({ error: 'Internal server error' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders(request) },
      });
    }
  },

  // ── SW4b + SW8: Daily cron (cron: 0 3 * * *) ─────────────────────────────
  //
  // Task 1 (SW4b): dead-letter webhook retry.
  //   Reads all wh_dlq_* KV entries, re-attempts each with a fresh timestamp.
  //   Deletes on 2xx; non-2xx entries remain until 7-day TTL expires.
  //
  // Task 2 (SW8): hostname health checks.
  //   HEADs every WL_CONFIGS hostname (wl_config.js; code, not KV)
  //   with a 10s timeout. Logs one `hostname_health` AE
  //   event per hostname. Persists a summary to STATUS_KV as
  //   `hostname_health:latest` (24h TTL) for the dashboard pull endpoint.
  //
  // Tasks run sequentially — DLQ retry first, then hostname checks.
  // scheduled() runs until the handler resolves; ctx.waitUntil is not used.
  // ─────────────────────────────────────────────────────────────────────────
  async scheduled(event, env, _ctx) {
    if (event.cron === '0 3 * * *') {
      // Task 1 — DLQ retry
      try {
        await retryDeadLetterQueue(env);
      } catch (e) {
        console.error('scheduled/dlq: unhandled error:', e);
      }

      // Task 2 — Hostname health checks
      try {
        await checkHostnameHealth(env);
      } catch (e) {
        console.error('scheduled/hostname_health: unhandled error:', e);
      }
      // Task 3 — the API's BTC reference rate, from the hourly price (SW-MCP-W1)
      try {
        await refreshBtcRate(env);
      } catch (e) {
        console.error('scheduled/btc_rate: unhandled error:', e);
      }

      // Task 4 — storage quota reconcile (B12-3, SR S1.9)
      try {
        await runQuotaReconcile(env);
      } catch (e) {
        console.error('scheduled/quota_reconcile: unhandled error:', e);
      }
    }

    // Sign-in tokens and sessions past expiry (B12-4a, S6.4). Hourly since
    // Tombstone-30 (was Task 5 at 03:00): a dead record is gone within the hour,
    // so "24 hours at most" holds. Deletes only rows already unusable.
    if (event.cron === '15 * * * *') {
      try {
        await sweepAuth(env);
      } catch {
        console.error('scheduled/auth_sweep: unhandled error');
      }
      // Ops-Alerts-1: add up the last 24 hours' counters, email any problem.
      try {
        await runOpsCheck(env);
      } catch {
        console.error('scheduled/ops_check: unhandled error');
      }
      // Navy-Office-Design-1: the price, once an hour, and the app's version when it changes.
      // Neither throws; each has its own time limit.
      await refreshHours(env);
      await noteRelease(env);
      // The day that ended at midnight, plus any night missed (04:15 UTC).
      if (new Date(event.scheduledTime).getUTCHours() === 4) {
        try {
          await saveDailyTotals(env);
        } catch (e) {
          console.error('scheduled/daily_totals: failed:', e?.name ?? 'error');
        }
      }
    }

    // Tombstone-30: after a transfer ends — expired purge, residue, and the
    // leftover record deleted 30 days on. Own cron, so its own request budget.
    if (event.cron === '33 3 * * *') {
      try {
        await runNightlySweep(env, Math.floor(Date.now() / 1000));
        await recordSweep(env, true);
      } catch (e) {
        console.error('scheduled/nightly_sweep: unhandled error:', e?.message ?? e);
        await recordSweep(env, false);
      }
    }
  },
};

// H1 (18 Oct 2026): every JSON response leaves with the same four hardening headers,
// applied here once instead of at each `new Response(JSON…)` site. Only
// application/json is touched — chunk downloads, text/plain and CORS are not.
// CORP is same-site, never same-origin: the app on share.refueler.io reads api.share.
// Cache-Control is set only where the route set none.
export function hardenJson(res) {
  const ct = res.headers.get('Content-Type') || '';
  if (!/^application\/json\b/i.test(ct)) return res;
  const out = new Response(res.body, res);
  out.headers.set('X-Content-Type-Options', 'nosniff');
  out.headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  out.headers.set('Cross-Origin-Resource-Policy', 'same-site');
  if (!out.headers.has('Cache-Control')) out.headers.set('Cache-Control', 'no-store');
  return out;
}

// H6a (30 Oct 2026): the host split runs first — Access token on the admin host,
// admin paths 404 everywhere else (admin_host.js). Nothing on the admin host carries CORS.
// Ops-Alerts-1: every R2 call that throws is counted (ops.js); results unchanged.
function withOps(env, ctx) {
  if (!env?.BUCKET) return env;
  const onError = () => { const p = count(env, 'r2_error'); ctx?.waitUntil?.(p); };
  return { ...env, BUCKET: countingBucket(env.BUCKET, onError) };
}

export default {
  ...worker,
  async scheduled(event, env, ctx) {
    return worker.scheduled(event, withOps(env, ctx), ctx);
  },
  async fetch(request, env, ctx) {
    env = withOps(env, ctx);
    const gate = await adminGate(request, env);
    if (gate) return hardenJson(gate);
    const res = hardenJson(await worker.fetch(request, env, ctx));
    return onAdminHost(request, env) ? stripCors(res) : res;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Status — GET /status
// ─────────────────────────────────────────────────────────────────────────────
async function handleStatus(request, env) {
  let current = null;
  try {
    const raw = await env.STATUS_KV.get('status:current', { type: 'json' });
    current = raw;
  } catch (e) {
    console.error('KV read error:', e);
  }

  // KV-Fix-1a: serve known fields only, each re-checked (KV is untrusted).
  const status = cleanStatus(current);
  if (status.updated_at === null) status.updated_at = Math.floor(Date.now() / 1000);
  return json(status);
}

// ─────────────────────────────────────────────────────────────────────────────
// SW8: Hostname health check cron task
//
// Called from scheduled() at 03:00 UTC daily. HEADs https://{hostname}/ for
// every white-label hostname in WL_CONFIGS (wl_config.js — code, not KV), with
// a 10-second timeout. API-Repair-1: it used to read a `hostname` field from
// wh_config_ KV records that nothing ever wrote; KV must not choose where the
// Worker sends requests (B12-SR X1).
//
// AE event per hostname: blob1 'hostname_health', blob2 hostname, blob3
// 'ok' | 'error' | 'timeout', blob4 HTTP status; double1 latency_ms,
// double2 http_status. Summary → STATUS_KV `hostname_health:latest` (24h TTL).
// ─────────────────────────────────────────────────────────────────────────────
async function checkHostnameHealth(env) {
  const REQUEST_TIMEOUT_MS = 10_000;
  const results = [];

  for (const hostname of wlHostnames()) {
    const t0 = Date.now();
    let httpStatus = 0;
    let statusStr  = 'error';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(`https://${hostname}/`, {
        method:  'HEAD',
        headers: { 'User-Agent': 'refueler-share-healthcheck/1.0' },
        signal:  controller.signal,
      });
      httpStatus = res.status;
      statusStr  = res.ok ? 'ok' : 'error';
    } catch (fetchErr) {
      statusStr = fetchErr?.name === 'AbortError' ? 'timeout' : 'error';
    } finally {
      clearTimeout(timer);
    }
    const latencyMs = Date.now() - t0;

    if (env.AE) {
      try {
        env.AE.writeDataPoint({
          blobs:   ['hostname_health', hostname, statusStr, httpStatus ? String(httpStatus) : ''],
          doubles: [latencyMs, httpStatus, 0, 0, 0],
          indexes: ['hostname_health'],
        });
      } catch (aeErr) {
        console.error('hostname_health: AE write failed:', aeErr);
      }
    }
    results.push({ hostname, status: statusStr, http_status: httpStatus, latency_ms: latencyMs });
    console.log(`hostname_health: ${hostname} → ${statusStr} (${httpStatus}) ${latencyMs}ms`);
  }

  // Persist summary for dashboard pull.
  const summary = {
    checked_at: Math.floor(Date.now() / 1000),
    count:      results.length,
    healthy:    results.filter(r => r.status === 'ok').length,
    results,
  };

  try {
    await env.STATUS_KV.put(
      'hostname_health:latest',
      JSON.stringify(summary),
      { expirationTtl: 24 * 3600 },
    );
  } catch (e) {
    console.error('hostname_health: KV summary write failed:', e);
  }

  console.log(`hostname_health: checked ${results.length} hostnames, ${summary.healthy} healthy`);
}

// ─────────────────────────────────────────────────────────────────────────────
// SW8: Admin hostname health pull — GET /admin/hostname-health
//
// X-Admin-Key gated. Reads `hostname_health:latest` from STATUS_KV and returns
// the last cron run's summary. 404 if no cron has run yet.
// ─────────────────────────────────────────────────────────────────────────────
async function handleAdminHostnameHealth(request, env) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;

  let summary;
  try {
    summary = await env.STATUS_KV.get('hostname_health:latest', { type: 'json' });
  } catch (e) {
    console.error('handleAdminHostnameHealth: KV read failed:', e);
    return err(502, 'KV read failed');
  }

  if (!summary) {
    return json({ checked_at: null, count: 0, healthy: 0, results: [] }, 200);
  }

  return json(summary);
}

// SW-MCP-W2 admin quota provision/cancel moved to handlers/api_admin.js (KV-Fix-2).

// ─────────────────────────────────────────────────────────────────────────────
// Client error reporting — POST /log/error (S36b)
// ─────────────────────────────────────────────────────────────────────────────
async function handleLogError(request, env, ctx) {
  const ip = getClientIp(request);
  const rl = await checkRateLimit(env, ip, 'log_error', 20, 60);
  if (rl.limited) return new Response('Too Many Requests', { status: 429 });

  let body;
  try { body = await request.json(); } catch { return new Response('OK', { status: 200 }); }
  if (!isJsonObject(body)) return new Response('OK', { status: 200 });

  // Strings only: anything else counts as empty, and is never coerced.
  const field   = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const context = field(body.context, 64);
  const message = field(body.message, 200);
  const detail  = field(body.detail, 200);

  // Share-B10-1 (B7 snag S93–S95): receiver A/B telemetry is NOT an error — it is
  // a legitimate completion signal that was mis-routed here and so polluted the
  // client-error log. The consumer frontend posts these as { context:'receiver_ab',
  // message:'receiver_ab_downloaded'|'receiver_ab_shown', detail:'variant:<x>' }.
  // Route them to a first-class AE event via logEvent() instead of the
  // 'client_error' blob: blob1 = the real event name (so shown vs downloaded stay
  // distinct), blob3 = the variant. They then count as their own events and drop
  // out of the Navy Office client-errors card automatically. No new browser header
  // or endpoint — the browser keeps POSTing to /log/error, so the
  // corsHeaders()/preflight contract is untouched.
  if (context === 'receiver_ab' || context.startsWith('receiver_ab')) {
    const eventName = message.startsWith('receiver_ab') ? message.slice(0, 64) : context;
    logEvent(env, { endpoint: eventName, status: 200, errorMsg: detail });
    return new Response('OK', { status: 200 });
  }

  // Error-Notes-1: the note as sent (with its uuid:xxxxxxxx) lives one day in KV;
  // Analytics Engine, which keeps three months and can't delete, gets it without
  // the transfer ID — enough to count failures by step, not to name a transfer.
  ctx.waitUntil(appendErrorNote(env, { context, message, detail }));
  try {
    env.AE.writeDataPoint({
      blobs:   ['client_error', context, scrubUuids(message), stripTransferId(detail)],
      doubles: [Date.now()],
      indexes: ['client_error'],
    });
  } catch {}

  return new Response('OK', { status: 200 });
}

// ─────────────────────────────────────────────────────────────────────────────
// API credential issuance — POST /api/v1/credential/issue  (SW2a/SW2c/SW-MCP-W2)
//
// HMAC-authenticated API-tier endpoint. Identity rail only until B7.
//
// Identity rail (SW-MCP-W2; store KV-Fix-2):
//   - Pool: Supabase api_credit_pools, one row per org_account_id (api_store.js).
//   - The spend is one atomic SQL call (api_credits_spend: row lock, so two issues
//     at once cannot overspend), awaited BEFORE the blind signature. If signing
//     then fails, the credit is refunded (api_credits_refund).
//   - Rules exactly applyQuotaSpend() (quota.js): lazy period reset, identity_api
//     metered overage to overage_ceiling, personal_api hard stop, cancelled 402.
//   - Supabase unreachable → 503. Never a KV fallback.
//
// Sandbox (rfs_test_live_): refused outright (403 sandbox_issue_unavailable).
//   Issuing would sign on the production mint key, i.e. hand out a real upload
//   credential (KV-Audit F6). Returns when a sandbox mint key exists.
//
// Anonymous rail: closed (503) until B7 — no row, no pool, ever.
//
// Request body:
//   { blinded_message, transfer_ref? }
//   transfer_ref: optional attribution string. Logged to AE only, max 128 chars.
//
// Response:
//   { signed_point, mint_pubkey, allocation_bytes, uuid, issued_tier,
//     commitment, expires_at, quota_remaining, period_end }
//
// Auth headers required:
//   Authorization:  HMAC-SHA256 key=rfs_live_{...}, sig={hex}, ts={unix}
//   X-Api-Sign-Key: rfs_sign_{...}
// ─────────────────────────────────────────────────────────────────────────────
async function handleApiCredentialIssue(request, env) {
  // ── Sandbox keys: refused before anything else (F6) ───────────────────────
  if (isSandboxRequest(parseHmacCredentials(request)?.apiKey)) {
    return new Response(
      JSON.stringify({
        error:   'Sandbox credential issuance is not available — sandbox keys cannot mint upload credentials.',
        code:    'sandbox_issue_unavailable',
        sandbox: true,
      }),
      { status: 403, headers: { 'Content-Type': 'application/json', 'X-Refueler-Sandbox': 'true' } }
    );
  }

  // ── Read body (needed for HMAC body-hash verification) ────────────────────
  let rawBody;
  let body;
  try {
    rawBody = await request.arrayBuffer();
    body    = JSON.parse(new TextDecoder().decode(rawBody));
  } catch {
    return err(400, 'Invalid JSON body');
  }

  // ── HMAC auth ──────────────────────────────────────────────────────────────
  let client;
  try {
    ({ client } = await requireApiAuth(request, rawBody, env));
  } catch (authErr) {
    if (authErr instanceof Response) return authErr;
    console.error('api_credential_issue: unexpected auth error:', authErr);
    return err(500, 'Authentication error');
  }

  // Fail closed before any quota or token spend if the commitment key is absent.
  if (!env.COMMITMENT_KEY) {
    console.error('api_credential_issue: COMMITMENT_KEY not configured');
    return err(500, 'Credential issuance not configured');
  }

  // ── Validate body ──────────────────────────────────────────────────────────
  const { blinded_message, transfer_ref } = body ?? {};
  if (!blinded_message) return err(400, 'Missing blinded_message');

  const safeTransferRef = transfer_ref
    ? String(transfer_ref).replace(/[\u0000-\u001F\u007F]/g, '').slice(0, 128)
    : null;

  if (client.rail !== 'identity') {
    // ── Anonymous rail: closed until B7 ──────────────────────────────────────
    // Capability-atom tokens will use credential format v2 (standard Cashu
    // proof verification against the API keyset) when the anonymous rail is
    // built at B7. Until then every request is refused, whatever it presents —
    // explicitly, not by a parse quirk (Cred-Fix-2a).
    return new Response(
      JSON.stringify({
        error: 'Anonymous rail token issuance not yet available — use identity rail or contact support',
        code:  'anon_rail_unavailable',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // ── Identity rail: atomic credit spend (Supabase) ─────────────────────────
  const CREDENTIAL_COST = 1; // 1 credit per issuance in v1
  const org = client.org_account_id;
  let spend;
  try {
    spend = await spendCredits(env, org, CREDENTIAL_COST);
  } catch (e) {
    if (!(e instanceof StoreUnavailable)) throw e;
    console.error('api_credential_issue: credit spend unavailable:', e.message);
    return err(503, 'Quota check unavailable — please retry');
  }

  if (!spend?.ok) {
    const code = spend?.code ?? 'quota_not_provisioned';
    logEvent(env, { endpoint: 'api_credential_issue', tier: TIERS.CHARTERED, status: 402, errorMsg: code });
    if (code === 'quota_not_provisioned') {
      return new Response(
        JSON.stringify({ error: 'No quota record found — contact support', code }),
        { status: 402, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return paymentRequired402(spend, CREDENTIAL_COST);
  }

  const quotaRemaining = spend.record.remaining;
  const quotaPeriodEnd = spend.record.period_end;

  // ───────────────────────────────────────────────────────────────────────────
  // Issue credential — same mint path as consumer
  // ───────────────────────────────────────────────────────────────────────────
  const API_EXPIRY_WINDOW = 90 * 24 * 3600;
  const uuid              = crypto.randomUUID();
  const issuedTier        = TIERS.CHARTERED;
  const mintKey           = env.MINT_PRIVATE_KEY; // identity rail (anonymous closed until B7)

  const commitment = await computeCommitment(env.COMMITMENT_KEY, uuid, issuedTier, API_EXPIRY_WINDOW);

  let signedPoint, mintPubkey, keysetId, dleq;
  try {
    ({ signedPoint, mintPubkey, keysetId, dleq } = await issueBlindSignature(blinded_message, mintKey));
  } catch (e) {
    console.error('api_credential_issue: blind sig error:', e);
    // KV-Fix-2: nothing was issued, so give the credit back.
    try { await refundCredits(env, org, CREDENTIAL_COST); }
    catch (re) { console.error('api_credential_issue: credit refund failed:', org, re?.message ?? re); }
    return err(500, 'Credential issuance failed');
  }

  const nowSeconds = Math.floor(Date.now() / 1000);

  // ── AE event ───────────────────────────────────────────────────────────────
  // Never logs apiKey, rail, or any PII.
  // blob4 carries transfer_ref (reusing http_protocol slot — AE has 4 blobs).
  if (env.AE) {
    try {
      env.AE.writeDataPoint({
        blobs:   ['api_credential_issue', issuedTier, '', safeTransferRef ?? ''],
        doubles: [0, 200, 0, 0, 0],
        indexes: ['api_credential_issue'],
      });
    } catch (e) {
      console.error('AE write failed (api_credential_issue):', e);
    }
  }

  const expiresAt = nowSeconds + API_EXPIRY_WINDOW;

  return json({
    signed_point:     signedPoint,
    mint_pubkey:      mintPubkey,
    keyset_id:        keysetId,
    dleq,
    allocation_bytes: CHARTERED_CAP_BYTES,        // KV-Fix-1a: the cap initiate enforces until B12-4a (target 250 GB, SW-Opus-1)
    uuid,
    issued_tier:      issuedTier,
    commitment,
    expires_at:       expiresAt,
    quota_remaining:  quotaRemaining,
    period_end:       quotaPeriodEnd,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Credential issue — POST /credential/issue
//
// S42c: UUID-bound credential issuance.
//
// The Worker generates the transfer UUID here — the client no longer generates
// it client-side. A commitment HMAC(COMMITMENT_KEY, uuid‖window‖tier) is
// computed (./commitment.js) and returned alongside the blind signature. The frontend echoes this
// commitment and issued_tier on chunk 0; the Worker recomputes and verifies.
//
// This closes the cross-transfer credential farming vector: a credential farmed
// for one UUID is cryptographically invalid for any other UUID.
//
// Nothing is stored. The binding lives in the commitment itself; only the
// Worker holds COMMITMENT_KEY, so only this endpoint (Turnstile-gated) and the
// HMAC-authed API issue path can mint a (uuid, commitment) pair.
// Full NUT-20 quote signatures deferred to B8 Rust mint.
//
// Resume-issue path removed (Cred-Fix-1). Resume uses the IDB-stored upload
// session token (Share-6); no client sends resume:true. It now returns 400.
// ─────────────────────────────────────────────────────────────────────────────

// Canonical expiry windows (seconds). Issue and /initiate both read this map;
// a change invalidates every outstanding commitment.
// Stripe-Account-1: 'citizen' replaces 'max'; 'creative' (30 d) is gone. A
// credential issued under an old name falls back to 'free' and its commitment
// fails at initiate (401 → the browser asks again) — plan v1 §7, no alias.
const EXPIRY_WINDOWS = {
  free:    7  * 24 * 3600,  //    604,800 s
  citizen: 90 * 24 * 3600,  //  7,776,000 s
};

async function handleCredentialIssue(request, env, mark = {}) {
  let body;
  try {
    body = await request.json();
  } catch {
    return err(400, 'Invalid JSON');
  }
  if (!isJsonObject(body)) return err(400, 'Invalid JSON');

  const { blinded_message, tier = 'free' } = body;
  if (!blinded_message || typeof blinded_message !== 'string') return err(400, 'Missing blinded_message');

  // Resume-issue path removed (Cred-Fix-1) — resume uses the upload session token.
  if (body.resume === true) {
    logEvent(env, { endpoint: 'credential_issue', tier: 'resume_rejected', status: 400, errorMsg: 'resume_issue_removed' });
    return err(400, 'Resume credential issuance is no longer supported');
  }

  // Fail closed before Turnstile is consumed if the commitment key is absent.
  if (!env.COMMITMENT_KEY) {
    console.error('credential_issue: COMMITMENT_KEY not configured');
    return err(500, 'Credential issuance not configured');
  }

  // ── Turnstile required ───────────────────────────────────────────────
  const { turnstile_token } = body;
  if (!turnstile_token || typeof turnstile_token !== 'string') return err(400, 'Missing turnstile_token or blinded_message');

  // Worker-Keys-2 leftover: a blinded_message that isn't a curve point is the caller's
  // mistake (400), found before the Turnstile token is spent, not a 500 after it.
  if (!isBlindedPoint(blinded_message)) return err(400, 'Invalid blinded_message');

  // Turnstile-Gate-1: made on the gate, for an upload (plan §5).
  const turnstileOk = await verifyTurnstileToken(turnstile_token, env.TURNSTILE_SECRET_KEY, appTurnstileRule(env, 'upload'));
  if (!turnstileOk) return err(403, 'Turnstile verification failed');

  // ── Turnstile nonce binding (S42d) ──────────────────────────────────────
  const nonceHash = await (async () => {
    const bytes = new TextEncoder().encode(turnstile_token);
    const hash  = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
  })();
  const nonceKey = `tt_nonce:${nonceHash}`;
  let nonceSeen = false;
  try {
    const existing = await env.STATUS_KV.get(nonceKey);
    nonceSeen = existing !== null;
  } catch (e) {
    console.error('Turnstile nonce KV read failed, proceeding:', e);
  }
  if (nonceSeen) {
    logEvent(env, { endpoint: 'credential_issue', tier: 'rate_limited', status: 429, latency: 0, errorMsg: 'turnstile_nonce_replay' });
    return err(429, 'Turnstile token already used');
  }
  env.STATUS_KV.put(nonceKey, '1', { expirationTtl: 600 }).catch(e =>
    console.error('Turnstile nonce KV write failed:', e)
  );

  // hasOwn: "constructor" or "__proto__" is not a tier.
  const issuedTier      = typeof tier === 'string' && Object.hasOwn(EXPIRY_WINDOWS, tier) ? tier : 'free';
  const expiryWindow    = EXPIRY_WINDOWS[issuedTier];
  const allocationBytes = TIER_CAPS[issuedTier] ?? TIER_CAPS.free;

  const uuid = crypto.randomUUID();

  const commitment = await computeCommitment(env.COMMITMENT_KEY, uuid, issuedTier, expiryWindow);

  let signedPoint, mintPubkey, keysetId, dleq;
  try {
    ({ signedPoint, mintPubkey, keysetId, dleq } = await issueBlindSignature(blinded_message, env.MINT_PRIVATE_KEY));
  } catch (e) {
    console.error('Blind sig error:', e);
    return err(500, 'Credential issuance failed');
  }

  mark.tier = issuedTier;
  return json({
    signed_point:     signedPoint,
    mint_pubkey:      mintPubkey,
    keyset_id:        keysetId,
    dleq,
    allocation_bytes: allocationBytes,
    uuid,
    issued_tier:      issuedTier,
    commitment,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Password unlock — POST /unlock (X-Transfer-UUID)
// ─────────────────────────────────────────────────────────────────────────────
async function handleAuth(request, env, uuid) {
  let body;
  try {
    body = await request.json();
  } catch {
    return err(400, 'Invalid JSON');
  }
  if (!isJsonObject(body)) return err(400, 'Invalid JSON');

  const { passphrase } = body;
  if (!passphrase || typeof passphrase !== 'string') return err(400, 'Missing passphrase');

  const { manifest, oversize: authOversize } = await safeGetManifest(env.BUCKET, uuid, env);
  if (authOversize) {
    logEvent(env, { endpoint: 'auth', status: 502, errorMsg: 'manifest_oversize' });
    return err(502, 'Transfer manifest exceeds size limit');
  }
  if (!manifest) return err(404, 'Transfer not found');

  const authNowSeconds = Math.floor(Date.now() / 1000);
  const authStatusCheck = checkTransferStatus(manifest, authNowSeconds);
  if (!authStatusCheck.ok) return err(authStatusCheck.status, authStatusCheck.body);

  if (!requiresPassphrase(manifest)) return err(400, 'Transfer is not passphrase-protected');
  if (isDownloadBlocked(manifest)) return err(410, 'Transfer expired');

  const submitted = await hashSecret(passphrase);
  const match = timingSafeEqual(submitted, manifest.p2sh_secret_hash);
  if (!match) {
    await new Promise(r => setTimeout(r, 200));
    return err(401, 'Incorrect passphrase');
  }

  const token = await issueDownloadToken(uuid, env, manifest.expiry_timestamp);
  if (!token) {
    // Worker-Keys-1: fail closed. Never signed with the mint key.
    logEvent(env, { endpoint: 'auth', status: 503, errorMsg: 'dl_token_key_missing' });
    return err(503, 'Unlock is unavailable — please try again shortly');
  }
  return json({ token });
}

// ─────────────────────────────────────────────────────────────────────────────
// Meta — GET /meta (X-Transfer-UUID)
// Public, no auth. Returns filename, expiry, chunk count, passphrase flag from manifest.
// total_bytes (Share-Size-1): new manifests don't store it, so it is null for them;
// served only for manifests written before 6 Oct 2026 until they expire. Key kept
// so the response shape is unchanged. Hard-null follow-up once those have gone.
async function handleMeta(request, env, uuid) {
  const { manifest } = await safeGetManifest(env.BUCKET, uuid, env);
  if (!manifest) {
    return new Response(JSON.stringify({ error: 'not_found' }), {
      status: 404, headers: { 'Content-Type': 'application/json' },
    });
  }
  // Share-DAD-2: deleted (tombstone) or being deleted (consumed guard written,
  // tombstone not yet) → 410 and nothing else — no size, expiry or chunk count.
  // OSA-Tools-2: a take-down (removed: true) → {"error":"removed"}, so the page
  // can say "removed after a report". Only /meta tells the two apart.
  if (manifest.consumed === true) {
    return new Response(JSON.stringify({ error: manifest.removed === true ? 'removed' : 'deleted' }), {
      status: 410, headers: { 'Content-Type': 'application/json' },
    });
  }
  return new Response(JSON.stringify({
    file_name:                manifest.file_name               ?? null,
    total_bytes:              manifest.total_bytes             ?? null,
    total_chunks:             manifest.total_chunks            ?? null,
    expiry_timestamp:         manifest.expiry_timestamp        ?? null,
    passphrase_protected:     !!manifest.p2sh_secret_hash,
    pending_destruction:      manifest.pending_destruction     ?? null,
    available_from_timestamp: manifest.available_from_timestamp  ?? null,
    available_until_timestamp: manifest.available_until_timestamp ?? null,
    timestamp_state:          getTimestampState(manifest),
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

// ─────────────────────────────────────────────────────────────────────────────
// Download — GET /download (X-Transfer-UUID + X-Part)
//
// SW5 additions:
//   - Emits cargo.discharged receipt at first complete download (last chunk
//     served for the first time), guarded by a KV once-flag
//     `receipt_discharged_guard:{uuid}`.
//   - For destroy-after-download transfers: co-located with
//     pending_destruction flip (same chunk — last chunk).
//   - No re-emit on re-download — once-flag is permanent until 7-day TTL.
//   - No recipient metadata (IP, UA, network) in any receipt field.
// ─────────────────────────────────────────────────────────────────────────────
// handleDownload — extracted to ./handlers/download.js (Share-6-5a).
//   Legacy serve preserved verbatim; verified path (merkle-spec §3 / B9-3)
//   added behind the per-manifest gate. index.js dispatches only (router).

// handleTimestampSubmit, handleTimestampSeal — moved to ./handlers/timestamp.js (SW9a)
// handleDeleteTransfer, handleOwnerDelete    — moved to ./handlers/delete_transfer.js (SW9a)
// handleStripeWebhook, handleCheckout, (status + portal removed B12-4a task 0),
// upsertSubscriber — moved to ./handlers/stripe_sub.js (SW9a); the Stripe calls
//   live in ./stripe.js (Stripe-Account-1)

// ═════════════════════════════════════════════════════════════════════════════
// Share-6-1 — direct-to-R2 upload: initiate + next-batch + presign smoke test.
//
// The legacy PUT /upload/:uuid/:chunk path was retired at Share-6-6b and its
// handler removed at Cred-Fix-1. This is the only upload path.
//
// Flow (Share-6-spec §3):
//   POST /upload/:uuid/initiate  → Cashu verify+spend once, size-cap, credit
//                                  debit (API tier), manifest, session token,
//                                  first batch of 256 presigned PutObject URLs.
//   POST /upload/:uuid/urls      → next batch, authed by the session token only.
//   (browser PUTs each ciphertext chunk direct to R2 — Worker not in the path.)
//   POST /upload/:uuid/finalise  → Share-6-3 (not this session).
// ═════════════════════════════════════════════════════════════════════════════

// Canonical expiry ceilings (seconds), keyed on resolvedTier.
// free/citizen (Stripe axis) and api (Chartered) are the live wire values.
const INITIATE_EXPIRY_MAX = {
  free:    7  * 24 * 3600,
  citizen: 90 * 24 * 3600,
  api:     90 * 24 * 3600,
};

const PART_SIZE_BYTES = 33_554_432; // 32 MiB (Share-6-spec §2, D-1) — must equal sweep_rules CHUNK_SIZE (tested)
const URL_BATCH_SIZE  = 256;        // Share-6-spec §6, D-5

// Constant-time string compare (matches the inline chunk-0 pattern). Used for
// commitment binding and session-token auth.
function ctEqual(a, b) {
  const ab = new TextEncoder().encode(String(a));
  const bb = new TextEncoder().encode(String(b));
  if (ab.length !== bb.length) return false;
  try {
    if (crypto.subtle.timingSafeEqual) return crypto.subtle.timingSafeEqual(ab, bb);
  } catch { /* fall through to manual compare */ }
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

// Resolve the R2 S3 endpoint config from Worker secrets/vars.
// The R2 secret access key is a Worker secret — never KV, never a URL (invariant).
function r2Config(env) {
  return {
    accountId:       env.CF_ACCOUNT_ID,
    accessKeyId:     env.R2_S3_ACCESS_KEY_ID,
    secretAccessKey: env.R2_S3_SECRET_ACCESS_KEY,
    bucket:          env.R2_BUCKET_NAME
                       || (env.ENVIRONMENT === 'production' ? 'refueler-share-prod' : 'refueler-share-dev'),
  };
}

// Build the MCP-spec §2.5 payment_required envelope from an applyQuotaSpend 402.
function paymentRequired402(response402, cost) {
  return new Response(
    JSON.stringify({
      error:             'payment_required',
      code:              response402.code,
      rail:              'identity',
      remaining_credits: response402.remaining_credits ?? 0,
      shortfall_credits: response402.shortfall_credits ?? cost,
      ...(response402.overage_credits !== undefined
        ? { overage_credits: response402.overage_credits, overage_ceiling: response402.overage_ceiling }
        : {}),
      payment: {
        method:        'out_of_band_v1',
        instructions:  'Request a credit top-up (or wait for your monthly reset) from your Refueler account.',
        dashboard_url: 'https://share.refueler.io/',
        offer:         null,
      },
    }),
    { status: 402, headers: { 'Content-Type': 'application/json' } }
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Initiate CORS (B12-4a-2). The public corsHeaders(), plus — only for an exact
// AUTH_ORIGINS origin on AUTH_API_HOST — Allow-Credentials, so a signed-in
// Citizen's cookie can travel on this one call (S6.6). The localhost echo in
// corsHeaders() never gets Allow-Credentials: isAuthOrigin is an exact list.
// ─────────────────────────────────────────────────────────────────────────────
const INITIATE_PATH = '/upload/initiate';

function initiateCors(request, env) {
  const h = { ...corsHeaders(request), 'Vary': 'Origin' };
  const origin = request.headers.get('Origin');
  if (onAuthHost(request, env) && isAuthOrigin(env, origin)) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Credentials'] = 'true';
  }
  return h;
}

function withHeaders(response, headers) {
  const h = new Headers(response.headers);
  for (const [k, v] of Object.entries(headers)) h.set(k, v);
  return new Response(response.body, { status: response.status, headers: h });
}

/** True when the request carries any session cookie (even a malformed one). */
function hasSessionCookie(request) {
  return (request.headers.get('Cookie') ?? '').includes(`${COOKIE_NAME}=`);
}

// ─────────────────────────────────────────────────────────────────────────────
// POST /upload/:uuid/initiate
// ─────────────────────────────────────────────────────────────────────────────
async function handleInitiate(request, env, ctx, uuid) {
  if (!UUID_RE.test(uuid)) {
    logEvent(env, { endpoint: 'upload_initiate', status: 400, errorMsg: 'invalid_uuid' });
    return err(400, 'Invalid transfer ID');
  }

  // Idempotency: a transfer that already has a manifest must not re-spend.
  const existing = await safeGetManifest(env.BUCKET, uuid, env);
  if (existing.oversize) return err(502, 'Transfer manifest exceeds size limit');
  if (existing.manifest) {
    logEvent(env, { endpoint: 'upload_initiate', status: 409, errorMsg: 'already_initiated' });
    return err(409, 'Transfer already initiated');
  }

  // ── Headers (migrated from chunk-0; no body, no per-chunk hash) ────────────
  // B12-3 (SR S1.4): whole positive safe integers only — "12abc", "1e9", "-1",
  // "0x10" and anything past 2^53 are refused, never parsed into something else.
  const strictInt = (h) => {
    const v = request.headers.get(h);
    if (v === null || !/^[1-9][0-9]{0,15}$/.test(v)) return 0;
    const n = Number(v);
    return Number.isSafeInteger(n) ? n : NaN;
  };
  const credential  = request.headers.get('X-Cashu-Credential');
  const totalChunks = strictInt('X-Total-Chunks');
  const totalBytes  = strictInt('X-Total-Bytes');
  const expiryTs    = strictInt('X-Expiry-Timestamp');
  if ([totalChunks, totalBytes, expiryTs].some(Number.isNaN)) {
    logEvent(env, { endpoint: 'upload_initiate', status: 400, errorMsg: 'unsafe_integer' });
    return err(400, 'Size and expiry headers must be whole numbers');
  }
  const p2shHash    = request.headers.get('X-P2SH-Secret-Hash') ?? null;
  const commitment  = request.headers.get('X-Credential-Commitment') ?? '';
  const issuedTier  = (request.headers.get('X-Issued-Tier') ?? 'free').trim().toLowerCase();
  const rawTransferRef = request.headers.get('X-Transfer-Ref') ?? null;
  const apiTransferRef = rawTransferRef
    ? String(rawTransferRef).replace(/[\u0000-\u001F\u007F]/g, '').slice(0, 128)
    : null;

  if (!credential || !totalChunks || !totalBytes || !expiryTs) {
    return err(400, 'Missing required headers');
  }
  // B12-1d (B12-SR S1.1): chunk count must match the byte count, so the signed
  // tail length is always 1…CHUNK_SIZE. Checked before any flag or spend.
  if (totalBytes < 1 || totalChunks !== Math.ceil(totalBytes / CHUNK_SIZE)) {
    logEvent(env, { endpoint: 'upload_initiate', status: 400, errorMsg: 'chunk_count_mismatch' });
    return err(400, 'X-Total-Chunks does not match X-Total-Bytes');
  }
  // B12-3 (SR S1.6): one ceiling everywhere — 8,000 chunks (250 GiB).
  if (totalChunks > MAX_TRANSFER_CHUNKS) {
    logEvent(env, { endpoint: 'upload_initiate', status: 400, errorMsg: 'total_chunks_exceeded' });
    return err(400, `X-Total-Chunks exceeds maximum of ${MAX_TRANSFER_CHUNKS}`);
  }
  if (!commitment) {
    logEvent(env, { endpoint: 'upload_initiate', status: 401, errorMsg: 'credential_commitment_missing' });
    return err(401, 'Missing credential commitment');
  }
  // Fail closed (before the test-credential flag is consumed) if the key is absent.
  if (!env.COMMITMENT_KEY) {
    console.error('upload_initiate: COMMITMENT_KEY not configured');
    logEvent(env, { endpoint: 'upload_initiate', status: 503, errorMsg: 'commitment_key_missing' });
    return err(503, 'Upload temporarily unavailable');
  }
  // B12-3: the session token is MAC'd — no key, no upload (before anything is consumed).
  if (!(await hasUploadSessionKey(env))) {
    console.error('upload_initiate: UPLOAD_SESSION_KEY not configured');
    logEvent(env, { endpoint: 'upload_initiate', status: 503, errorMsg: 'session_key_missing' });
    return err(503, 'Upload temporarily unavailable');
  }

  // ── KV-Fix-1b (B12-SR S2): soak-test bypass ──────────────────────────────
  // Selected ONLY by a MAC'd X-Test-Credential (testcred.js) for this UUID, with
  // no manifest in R2 (checked above) and the KV single-use flag unset. Anything
  // else → the normal paid path. Skips Cashu verify, the spend INSERT and the
  // API pool; NOT the expiry ceiling. Cap = cap_chunks × CHUNK_SIZE.
  // The old test_credential:{uuid} KV flag is never read (P2).
  let testCred = null;
  const testCredUsedKey = `${TESTCRED_USED_PREFIX}${uuid}`;
  {
    const tc = await checkTestCredential(env, request.headers.get('X-Test-Credential'), uuid, Math.floor(Date.now() / 1000));
    if (tc) {
      try {
        if ((await env.STATUS_KV.get(testCredUsedKey)) === null) testCred = tc;
      } catch (e) {
        console.error('handleInitiate: testcred flag read failed, normal path:', e);
      }
    }
  }
  const isTestCredential = testCred !== null;

  // ── API-Repair-1 (P3): a Chartered-tier credential needs an HMAC-signed initiate ─
  // The client — and so the pool debited and the sealed owner in the manifest —
  // comes from requireApiAuth only; no header names it. Production keys only.
  // Refused before anything is consumed. X-Api-Live-Key is no longer read.
  // Exception: an admin soak credential (MAC'd X-Test-Credential, checked above;
  // issued at the Chartered tier) has no client — no auth, no debit, no cref_ct.
  let apiOrg  = null;
  let crefCt  = null;
  let quotaRef = null;   // B12-3: Registered-rail quota account (hex), server-derived only
  const isChartered = isCharteredTier(issuedTier);
  if (isChartered && !isTestCredential) {
    let client;
    try {
      ({ client } = await requireApiAuth(request, await request.arrayBuffer(), env));
    } catch (authErr) {
      if (!(authErr instanceof Response)) throw authErr;
      logEvent(env, { endpoint: 'upload_initiate', tier: TIERS.CHARTERED, status: authErr.status, errorMsg: 'chartered_auth_failed' });
      return authErr;
    }
    apiOrg = client.org_account_id;
    crefCt = await sealCref(env, uuid, apiOrg, apiTransferRef);
    if (!crefCt) {
      console.error('upload_initiate: SHARE_SEAL_KEY unavailable — refusing Chartered initiate');
      logEvent(env, { endpoint: 'upload_initiate', tier: TIERS.CHARTERED, status: 503, errorMsg: 'seal_key_missing' });
      return err(503, 'Upload temporarily unavailable');
    }
    // B12-3 (SR S1.4): the quota account comes from the authenticated org only.
    quotaRef = await quotaRefFor(env, apiOrg);
    if (!quotaRef) {
      console.error('upload_initiate: QUOTA_REF_KEY unavailable — refusing Chartered initiate');
      logEvent(env, { endpoint: 'upload_initiate', tier: TIERS.CHARTERED, status: 503, errorMsg: 'quota_key_missing' });
      return err(503, 'Upload temporarily unavailable');
    }
  }
  // ── Citizen (B12-4a-2, SR S6.10): the principal comes from the S6 session ──
  // only, and only when the browser chose to send the cookie (upload.js does so
  // unless the sender picked "Send without my account"). A cookie means all
  // three of S6.6: valid session · X-CSRF · exact Origin — else 401/403 before
  // anything is consumed. Only a citizen session counts; an org admin session
  // can't upload through the web page. Paid (active + period not over) →
  // 'citizen' + the Citizen's quota; unpaid → Pro Bono, no quota.
  // Pro Bono and soak: quotaRef stays null — no reservation, no qref_ct.
  // Bearer-rail principals never get one (X2).
  let citizenPaid = false;
  if (!isChartered && !isTestCredential && hasSessionCookie(request) && onAuthHost(request, env)) {
    const sess = await requireSession(request, env, { stateChanging: true });
    if (sess instanceof Response) {
      logEvent(env, { endpoint: 'upload_initiate', status: sess.status, errorMsg: 'citizen_session_refused' });
      return sess;
    }
    if (sess.kind !== 'citizen') {
      logEvent(env, { endpoint: 'upload_initiate', status: 403, errorMsg: 'session_not_citizen' });
      return err(403, 'This sign-in cannot upload — send without your account');
    }
    let tier;
    try { tier = await citizenTier(env, sess.ref); }
    catch (e) {
      if (!(e instanceof StoreUnavailable)) throw e;
      console.error('upload_initiate: entitlement store unavailable:', e.message);
      return err(503, 'Account check unavailable — please retry');
    }
    if (tier === CITIZEN) {
      quotaRef = await citizenQuotaRefFor(env, sess.ref);
      if (!quotaRef) {
        console.error('upload_initiate: QUOTA_REF_KEY unavailable — refusing Citizen initiate');
        return err(503, 'Upload temporarily unavailable');
      }
      citizenPaid = true;
    }
  }

  // ── Resolved tier — never issued_tier for the cap ─────────────────────────
  // Cred-Fix-1: no request header selects a tier. B12-4a-2: 'api' only after
  // the Chartered HMAC check, 'citizen' only from a paid Citizen session. Soak
  // credentials stay 'free' (their cap comes from the MAC'd token).
  const resolvedTier = (isChartered && !isTestCredential) ? TIERS.CHARTERED
                     : citizenPaid ? CITIZEN
                     : 'free';
  // Test credential: cap from the MAC'd token; TIER_CAPS is not consulted.
  const tierCap = isTestCredential
    ? testCred.capChunks * CHUNK_SIZE
    : (TIER_CAPS[resolvedTier] ?? TIER_CAPS.free);

  // ── UUID-bound commitment verification (S42c) ──────────────────────────────
  let expectedCommitment;
  if (isChartered) {
    const API_EXPIRY_WINDOW = 90 * 24 * 3600;
    expectedCommitment = await computeCommitment(env.COMMITMENT_KEY, uuid, TIERS.CHARTERED, API_EXPIRY_WINDOW);
  } else {
    const canonicalTier  = EXPIRY_WINDOWS[issuedTier] !== undefined ? issuedTier : 'free';
    expectedCommitment   = await computeCommitment(env.COMMITMENT_KEY, uuid, canonicalTier, EXPIRY_WINDOWS[canonicalTier]);
  }
  if (!ctEqual(commitment, expectedCommitment)) {
    logEvent(env, { endpoint: 'upload_initiate', tier: resolvedTier, status: 401, errorMsg: 'credential_uuid_mismatch' });
    return err(401, 'Credential commitment mismatch');
  }

  // ── Expiry tier validation ─────────────────────────────────────────────────
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (expiryTs <= nowSeconds) {
    logEvent(env, { endpoint: 'upload_initiate', tier: resolvedTier, status: 400, errorMsg: 'expiry_in_past' });
    return err(400, 'X-Expiry-Timestamp is in the past');
  }
  // KV-Fix-1b (P2): the ceiling applies to test credentials too.
  {
    const maxWindow = INITIATE_EXPIRY_MAX[resolvedTier] ?? INITIATE_EXPIRY_MAX.free;
    if (expiryTs > nowSeconds + maxWindow) {
      logEvent(env, { endpoint: 'upload_initiate', tier: resolvedTier, status: 400, errorMsg: 'expiry_exceeds_tier' });
      return err(400, `X-Expiry-Timestamp exceeds maximum window for ${resolvedTier} tier (${maxWindow / 86400} days)`);
    }
  }

  // ── Size-cap guard (§5) — resolvedTier, never issued_tier. 413 on breach ───
  if (totalBytes > tierCap) {
    logEvent(env, { endpoint: 'upload_initiate', tier: resolvedTier, status: 413, errorMsg: 'declared_total_exceeds_cap' });
    return err(413, `Declared total ${totalBytes} bytes exceeds ${resolvedTier} tier cap of ${tierCap} bytes`);
  }

  // ── Cashu verify + spend ───────────────────────────────────────────────────
  // KV-Fix-1b: test credentials skip both the BDHKE verify and the Supabase
  // spent_tokens INSERT. Single use = no manifest in R2 + testcred_used:{uuid}
  // (set at the spend point below). No serial → no Supabase write.
  // Credential format v2 only (Cred-Fix-2b): a standard Cashu proof {id, secret, C},
  // verified k·Y == C (serial = hex(Y)). Anything else → 401, nothing spent.
  let serial;
  if (!isTestCredential) {
    try {
      serial = verifyProofV2(JSON.parse(credential), env.MINT_PRIVATE_KEY).serial;
    } catch {
      logEvent(env, { endpoint: 'upload_initiate', tier: resolvedTier, status: 401, errorMsg: 'credential_invalid' });
      return err(401, 'Invalid credential');
    }
  }

  // ── API-tier credit-pool pre-check — refuse (402) BEFORE the Cashu spend. ──
  // KV-Fix-2: the pool is Supabase. This read + applyQuotaSpend is advisory (saves
  // burning a credential on an obviously empty pool); the binding debit is the
  // atomic api_credits_spend AFTER the spend INSERT commits, below. The pool is
  // the authenticated org's (API-Repair-1). Test credentials never debit.
  let apiCost = 0;
  const isApiTier = !isTestCredential && isChartered;
  if (isApiTier) {
    apiCost = computeTransferCost(totalBytes);
    let pool;
    try {
      pool = await getPool(env, apiOrg);
    } catch (e) {
      if (!(e instanceof StoreUnavailable)) throw e;
      console.error('upload_initiate: quota store unavailable:', e.message);
      return err(503, 'Quota check unavailable — please retry');
    }
    if (!pool) {
      logEvent(env, { endpoint: 'upload_initiate', tier: TIERS.CHARTERED, status: 402, errorMsg: 'quota_not_provisioned' });
      return new Response(
        JSON.stringify({ error: 'No quota record found — contact support', code: 'quota_not_provisioned' }),
        { status: 402, headers: { 'Content-Type': 'application/json' } }
      );
    }
    const { response402 } = applyQuotaSpend(pool, apiCost, nowSeconds);
    if (response402) {
      logEvent(env, { endpoint: 'upload_initiate', tier: TIERS.CHARTERED, status: 402, errorMsg: response402.code });
      return paymentRequired402(response402, apiCost);
    }
  }

  // ── Tidal / destroy-after-download (migrated from chunk-0) ─────────────────
  const destroyAfterDownload = request.headers.get('X-Destroy-After-Download') === '1';
  const availableFromHeader  = request.headers.get('X-Available-From');
  const availableUntilHeader = request.headers.get('X-Available-Until');
  const hasTidalHeaders = availableFromHeader !== null || availableUntilHeader !== null;

  if (hasTidalHeaders && !isTidalPermitted(resolvedTier)) {
    logEvent(env, { endpoint: 'upload_initiate', tier: resolvedTier, status: 403, errorMsg: 'tidal_tier_gate' });
    return err(403, 'Availability scheduling requires a paid subscription');
  }

  let availableFromTs = null;
  let availableUntilTs = null;
  if (availableFromHeader !== null) {
    availableFromTs = parseInt(availableFromHeader, 10);
    if (isNaN(availableFromTs)) return err(400, 'X-Available-From must be a unix timestamp (integer)');
  }
  if (availableUntilHeader !== null) {
    availableUntilTs = parseInt(availableUntilHeader, 10);
    if (isNaN(availableUntilTs)) return err(400, 'X-Available-Until must be a unix timestamp (integer)');
  }
  const tidalInvariantError = validateTidalHeaders(availableFromTs, availableUntilTs, nowSeconds, expiryTs);
  if (tidalInvariantError) {
    logEvent(env, { endpoint: 'upload_initiate', tier: resolvedTier, status: 400, errorMsg: 'tidal_invariant_violation' });
    return err(400, tidalInvariantError);
  }

  // ── Upload session (B12-3, SR S1.2/S1.3) — minted before the reservation, ──
  // which is keyed by its hash. One clock: session, reservation and every URL
  // end at sessionExp = min(now + UPLOAD_WINDOW, transfer expiry).
  const sessionExp   = sessionExpiry(nowSeconds, expiryTs);
  const sessionToken = await makeSessionToken(env, uuid, totalChunks, sessionExp);
  if (!sessionToken) return err(503, 'Upload temporarily unavailable');
  const sessHash = await sessionHash(sessionToken);

  // ── Reserve quota (B12-3, SR S1.5/S1.6): after every local check, BEFORE ──
  // the spend — a reservation is reversible, a spend isn't. Registered-rail
  // Chartered only (quotaRef set above). Every failure below releases it.
  let qrefCt = null;
  let reserved = false;
  const cancelReservation = async (why) => {
    if (!reserved) return;
    reserved = false;
    try { await releaseQuota(env, quotaRef, sessHash, totalChunks, false); }
    catch (e) { console.error(`upload_initiate: reservation release failed (${why}); expires at session end:`, e?.message ?? e); }
  };
  if (quotaRef) {
    qrefCt = await sealQref(env, uuid, quotaRef, sessHash);
    if (!qrefCt) {
      console.error('upload_initiate: SHARE_SEAL_KEY unavailable — refusing quota-bound initiate');
      return err(503, 'Upload temporarily unavailable');
    }
    let rsv;
    try {
      rsv = await reserveQuota(env, quotaRef, sessHash, totalChunks, sessionExp);
      // B12-4a-2: a Citizen's account-of-one is created on first upload. Only on
      // not_provisioned — provision overwrites the limit, so never otherwise.
      if (citizenPaid && rsv?.code === 'quota_not_provisioned') {
        await provisionQuota(env, quotaRef, { kind: 'registered', limitChunks: CITIZEN_LIMIT_CHUNKS, maxInFlight: DEFAULT_MAX_IN_FLIGHT });
        rsv = await reserveQuota(env, quotaRef, sessHash, totalChunks, sessionExp);
      }
    } catch (e) {
      if (!(e instanceof StoreUnavailable)) throw e;
      console.error('upload_initiate: quota store unavailable:', e.message);
      return err(503, 'Quota check unavailable — please retry');
    }
    if (!rsv?.ok) {
      const code = rsv?.code ?? 'quota_exceeded';
      logEvent(env, { endpoint: 'upload_initiate', tier: resolvedTier, status: code === 'too_many_in_flight' ? 429 : 402, errorMsg: code });
      if (code === 'too_many_in_flight') {
        return json({ error: 'Too many uploads in progress for this account', code }, 429);
      }
      if (code === 'quota_not_provisioned') {
        return json({ error: 'No storage quota found — contact support', code }, 402);
      }
      // Citizen 402: exact figures — it's their own account (SR S5).
      if (citizenPaid) {
        return json({
          error: 'Your Citizen storage is full — wait for transfers to be collected or expire',
          code: 'quota_exceeded',
          held_chunks: (rsv?.used_chunks ?? 0) + (rsv?.reserved_chunks ?? 0),
          limit_chunks: rsv?.limit_chunks ?? 0,
          need_chunks: totalChunks,
        }, 402);
      }
      // Chartered 402: the held share as a 5 % band, never exact figures (SR S5).
      return json({ error: 'Storage quota full — wait for transfers to be collected or expire', code: 'quota_exceeded', band: quotaBand(rsv ?? {}) }, 402);
    }
    reserved = true;
  }

  // ── Spend — atomic double-spend guard: INSERT-on-serial (B8 §D-3). ─────────
  // sig → BDHKE done above; this INSERT is the point of no return. 409 conflict
  // = already spent (fire-and-forget log). This is the LAST Supabase write.
  // KV-Fix-1b: a test credential instead sets its single-use flag here (the R2
  // manifest written below is the durable guard; the flag stops a parallel replay).
  if (isTestCredential) {
    try {
      await env.STATUS_KV.put(testCredUsedKey, '1',
        { expirationTtl: Math.max(testCred.exp - nowSeconds + 300, 60) });
    } catch (e) {
      console.error('handleInitiate: testcred flag write failed:', e);
      return err(502, 'Session store unavailable');
    }
    console.log(`handleInitiate: test credential bypass uuid=${String(uuid).slice(0, 8)} cap_chunks=${testCred.capChunks}`);
  } else {
    const meltRes = await supabaseFetch(env, 'POST', '/rest/v1/spent_tokens', { serial });
    if (meltRes.status === 409) {
      supabaseFetch(env, 'POST', '/rest/v1/double_spend_attempts', {
        serial, uuid, attempted_at: new Date().toISOString(),
      }).then(r => {
        if (!r.ok) r.text().then(t => console.error('double_spend_attempts write failed:', t));
      }).catch(e => console.error('double_spend_attempts fetch error:', e));
      logEvent(env, { endpoint: 'upload_initiate', tier: resolvedTier, status: 409, errorMsg: 'credential_double_spend' });
      await cancelReservation('double_spend');
      return err(409, 'Credential already spent');
    }
    if (!meltRes.ok) {
      console.error('spend INSERT failed:', serial, await meltRes.text());
      await cancelReservation('ledger_unavailable');
      return err(502, 'Ledger unavailable');
    }
  }

  // ── Credit debit — atomic, awaited, only after the spend commits (KV-Fix-2) ─
  // A double-spend (409) above never reaches here, so it never debits credits.
  // If the pool refuses now (a concurrent spend won the race) or Supabase fails,
  // the spent_tokens row is deleted so the credential is not burnt, and we refuse.
  if (isApiTier) {
    let debit = null;
    let debitErr = null;
    try {
      debit = await spendCredits(env, apiOrg, apiCost);
    } catch (e) {
      if (!(e instanceof StoreUnavailable)) throw e;
      debitErr = e;
    }
    if (!debit?.ok) {
      const un = await supabaseFetch(env, 'DELETE', `/rest/v1/spent_tokens?serial=eq.${encodeURIComponent(serial)}`)
        .catch(e => ({ ok: false, statusText: String(e) }));
      if (!un.ok) console.error('initiate: credential un-spend failed:', serial, un.status ?? un.statusText);
      await cancelReservation('debit_refused');
      if (debitErr) {
        console.error('upload_initiate: credit debit unavailable:', debitErr.message);
        return err(503, 'Quota check unavailable — please retry');
      }
      logEvent(env, { endpoint: 'upload_initiate', tier: TIERS.CHARTERED, status: 402, errorMsg: debit?.code ?? 'debit_refused' });
      return paymentRequired402(debit ?? { code: 'quota_not_provisioned' }, apiCost);
    }
  }

  // ── Manifest: upload_complete:false, chunks_received:[], filename constant ──
  // No merkle_root here — the browser writes it at /finalise (Share-6-3 / B9-1).
  const manifest = createManifest({
    uuid,
    tier: resolvedTier,
    totalChunks,
    // No totalBytes (Share-Size-1): the size is used above for the cap, cost and
    // tail URL, then dropped. The recipient gets it from the link fragment.
    expiryTimestamp: expiryTs,
    blake3Root: null,
    p2shSecretHash: p2shHash,
  });
  manifest.file_name       = 'encrypted-payload'; // D-1: real name in fragment only
  manifest.chunks_received = [];
  manifest.upload_complete = false;
  manifest.status          = 'uploading';  // finalise sets 'complete' (OSA-Tools-2 F5); nothing reads it
  manifest.upload_mode     = 'direct-r2'; // Share-6 marker for finalise/download branch
  if (isTestCredential) manifest.soak = true; // B12-SR S2.5: own Navy Office line (B12-3)

  if (destroyAfterDownload) manifest.pending_destruction = false; // armed
  if (availableFromTs !== null)  manifest.available_from_timestamp  = availableFromTs;
  if (availableUntilTs !== null) manifest.available_until_timestamp = availableUntilTs;

  // API-Repair-1 (F2): the client is sealed, never stored raw. cref_ct holds
  // org_account_id + transfer_ref; buildTombstone drops it on every deletion path.
  if (crefCt) manifest.cref_ct = crefCt;
  // B12-3 (SR S3(a)): the quota account + session hash, sealed — never raw.
  if (qrefCt) manifest.qref_ct = qrefCt;

  // X6 (B12-SR): create-if-absent. The early existence check above saves a
  // spend in the common case; this conditional put closes the race (two
  // initiates on one UUID: exactly one creates, proven on real R2 at B12-3).
  // The credential is spent either way — it was spent on a UUID that was taken.
  if (!(await putManifestIfAbsent(env.BUCKET, uuid, manifest))) {
    logEvent(env, { endpoint: 'upload_initiate', status: 409, errorMsg: 'already_initiated_race' });
    await cancelReservation('manifest_exists');
    return err(409, 'Transfer already initiated');
  }

  // ── Execution Dock KV entry (TG-4; OSA-Tools-2 §6) ─────────────────────────
  // Awaited, one retry after 250 ms, then logged (uuid8) — initiate never fails
  // because of the dock (F1: an un-awaited put could be dropped once the
  // response was sent). The entry carries the transfer ID (F2) and also rides
  // in the key's metadata, so the dock reads every row from list() alone (F3).
  await writeDockEntry(env.STATUS_KV, uuid, {
    uuid,
    expiry_timestamp: expiryTs,
    tier:             resolvedTier,
    file_name:        'encrypted-payload',
    created_at:       nowSeconds,
  }, nowSeconds);

  // NOTE: the cargo.accepted receipt is deferred to /finalise (Share-6-3, spec
  // §3③.4). Under direct-R2 the transfer is not "accepted" until finalise
  // validates completeness — so it is NOT emitted here. (In the legacy chunk-0
  // path it fired at manifest-write; that path is unchanged.)

  // Upload session: MAC'd token minted above (B12-3). No KV record — the bound
  // lives in the MAC and "spent"/"deleted" live in the R2 manifest.

  // ── First batch of presigned PutObject URLs (§6) ───────────────────────────
  let presign;
  try {
    // SR S1.2: every URL expires with the session.
    presign = await makePresigner({ ...r2Config(env), expiresIn: Math.min(PRESIGN_EXPIRY, sessionExp - nowSeconds) });
  } catch (e) {
    console.error('makePresigner failed:', e);
    return err(503, 'R2 presigning not configured');
  }
  // B12-1d (B12-SR S1.1): every URL signs content-length. Full chunks 0…N−2 are
  // exactly CHUNK_SIZE + tag; the tail N−1 is issued here only, as tail_url, signed
  // for its exact ciphertext length (never stored — /urls can't re-issue it).
  const fullCount  = totalChunks - 1;
  const firstCount = Math.min(fullCount, URL_BATCH_SIZE);
  const urls = [];
  for (let i = 0; i < firstCount; i++) {
    const { url, expires } = await presign(`${uuid}/${String(i).padStart(4, '0')}`,
                                           { contentLength: CHUNK_SIZE + CHUNK_TAG_BYTES });
    urls.push({ index: i, url, expires });
  }
  const batchNext = fullCount > URL_BATCH_SIZE ? URL_BATCH_SIZE : null;
  const tail = await presign(`${uuid}/${String(fullCount).padStart(4, '0')}`,
                             { contentLength: (totalBytes - fullCount * CHUNK_SIZE) + CHUNK_TAG_BYTES });

  return json({
    uuid,
    session_token: sessionToken,
    part_size:     PART_SIZE_BYTES,
    total_chunks:  totalChunks,
    urls,
    batch_next:    batchNext,
    tail_url:      { index: fullCount, url: tail.url, expires: tail.expires },
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// POST /upload/:uuid/urls  — next presigned-URL batch, session-token authed.
// Never re-verifies or re-spends Cashu (spec §6, do-not-retry §10).
// Body: { from:int, count:int }.  Returns { urls:[{index,url,expires}], batch_next }.
// ─────────────────────────────────────────────────────────────────────────────
async function handleUploadUrls(request, env, uuid) {
  if (!UUID_RE.test(uuid)) return err(400, 'Invalid transfer ID');

  // ── Session-token auth (B12-3, SR S1.3): MAC'd; the bound is in the MAC ────
  const nowSeconds = Math.floor(Date.now() / 1000);
  const session = await verifySessionToken(env, request.headers.get('X-Upload-Session') ?? '', uuid, nowSeconds);
  if (!session) {
    logEvent(env, { endpoint: 'upload_urls', status: 401, errorMsg: 'session_token_invalid' });
    return err(401, 'Invalid or expired upload session');
  }

  // ── Manifest state (R2 is the truth for spent / deleted) ───────────────────
  const { manifest, oversize } = await safeGetManifest(env.BUCKET, uuid, env);
  if (oversize) return err(502, 'Transfer manifest exceeds size limit');
  if (!manifest) return err(404, 'Transfer not found');
  if (manifest.consumed === true) return err(410, 'Transfer has been destroyed');
  if (manifest.upload_complete) return err(409, 'Upload already complete');
  if (manifest.total_chunks !== session.totalChunks) return err(409, 'Upload session does not match transfer');
  const totalChunks = session.totalChunks;

  let body;
  try {
    body = await request.json();
  } catch {
    return err(400, 'Invalid JSON');
  }
  if (!isJsonObject(body)) return err(400, 'Invalid JSON');
  // B12-1d: /urls serves full chunks 0…N−2 only. The tail URL came from
  // /initiate; from ≥ N−1 is a plain 400 (the frontend's old-record signal).
  const fullCount = totalChunks - 1;
  // JSON numbers only, never coerced.
  const from  = body.from;
  let   count = body.count;
  if (!Number.isInteger(from) || from < 0 || from >= fullCount) {
    return err(400, 'from out of range');
  }
  if (!Number.isInteger(count) || count < 1) {
    return err(400, 'count must be a positive integer');
  }
  count = Math.min(count, URL_BATCH_SIZE, fullCount - from);

  let presign;
  try {
    // SR S1.2: never valid past the session.
    presign = await makePresigner({ ...r2Config(env), expiresIn: Math.min(PRESIGN_EXPIRY, session.sessionExp - nowSeconds) });
  } catch (e) {
    console.error('makePresigner failed:', e);
    return err(503, 'R2 presigning not configured');
  }
  const urls = [];
  for (let i = from; i < from + count; i++) {
    const { url, expires } = await presign(`${uuid}/${String(i).padStart(4, '0')}`,
                                           { contentLength: CHUNK_SIZE + CHUNK_TAG_BYTES });
    urls.push({ index: i, url, expires });
  }
  const next = (from + count) < fullCount ? (from + count) : null;

  return json({ uuid, urls, batch_next: next });
}

// ─────────────────────────────────────────────────────────────────────────────
// POST /admin/r2-presign-test  — X-Admin-Key gated. DEV bucket only.
// Presigns one PutObject without a Cashu credential. Cannot mint a prod write URL.
// Worker-Keys-1: production's R2 token reaches refueler-share-prod only, so R2 answers 403 to
// the URL this returns. That is the point: bin/r2-token-cutover.mjs uses it to prove the scope.
// Body (optional): { key }.  Returns { url, expires, bucket, key }.
// ─────────────────────────────────────────────────────────────────────────────
async function handleAdminR2PresignTest(request, env) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;

  let body = {};
  try { body = await request.json(); } catch { /* optional body */ }

  const key = (typeof body.key === 'string' && body.key)
    ? body.key.replace(/[^0-9A-Za-z/_-]/g, '')
    : `share-6-1-smoke/${crypto.randomUUID()}/0000`;

  // B12-1b: optional signed content-length — proves R2 enforces S1.1.
  let contentLength;
  if (body.content_length !== undefined) {
    contentLength = body.content_length;
    if (!Number.isSafeInteger(contentLength) || contentLength < 0) {
      return err(400, 'content_length must be a non-negative integer');
    }
  }

  const cfg = {
    accountId:       env.CF_ACCOUNT_ID,
    accessKeyId:     env.R2_S3_ACCESS_KEY_ID,
    secretAccessKey: env.R2_S3_SECRET_ACCESS_KEY,
    bucket:          'refueler-share-dev', // forced — never prod from this endpoint
  };
  if (!cfg.accessKeyId || !cfg.secretAccessKey) {
    return err(503, 'R2 API token not configured (set R2_S3_ACCESS_KEY_ID / R2_S3_SECRET_ACCESS_KEY)');
  }
  try {
    const { url, expires } = await presignPutObject({ ...cfg, key, contentLength });
    return json({ ok: true, bucket: cfg.bucket, key, url, expires, content_length: contentLength ?? null });
  } catch (e) {
    return err(500, `Presign failed: ${e.message}`);
  }
}