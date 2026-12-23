// ── frontend/upload-clock.js — the time an upload's expiry is counted from ───
// Born Share-Clock-1 (23 Dec 2026). The Worker allows exactly 7 days by its own clock, so a
// device even a second fast asked for too long and /upload/initiate answered 400. The time
// used is the earlier of this device's clock and the Date header of our own site. If the
// header can't be read, or doesn't come within 3 s, it is this device's clock, as before.
// Nothing about the transfer is sent: a HEAD for this site's front page. Imports nothing.
// ─────────────────────────────────────────────────────────────────────────────

export const CLOCK_WAIT_MS = 3000;

// Pure: the earlier of the two, in whole seconds. dateHeader null or unreadable → the device.
export function earlierSecs(deviceMs, dateHeader) {
  const site = Date.parse(dateHeader || '');
  return Math.floor((Number.isFinite(site) ? Math.min(deviceMs, site) : deviceMs) / 1000);
}

// Never rejects and never waits longer than waitMs. no-store: a kept answer has an old Date.
export async function siteDate(waitMs = CLOCK_WAIT_MS) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), waitMs);
  try {
    const res = await fetch('/', { method: 'HEAD', cache: 'no-store', credentials: 'omit', signal: stop.signal });
    return res.headers.get('Date');
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function uploadNowSecs() {
  const site = await siteDate();
  return earlierSecs(Date.now(), site);
}
