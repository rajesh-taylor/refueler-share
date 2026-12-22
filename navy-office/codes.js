// codes.js — what each error code means, for the Health page (B12-2; its own file since Navy-Office-Design-1).
// kind: 'real'     — something failed for a person.
//       'detail'   — the step that failed behind an "Upload stopped" line: listed, not the failure itself.
//       'expected' — retries, closed links, and the page refusing a changed file.

const RETRY = 'One try at sending a part failed; the page waits and tries again by itself.';
const RETRY_WORRY = 'Only if “Upload stopped” lines appear alongside.';
const REFUSED_RESUME = 'Working as designed: the page refused to continue an upload with a different file.';
export const BROWSER_CODES = {
  'upload_stopped:network':    { kind: 'real', label: 'Upload stopped · couldn’t reach Refueler', means: 'Several tries failed in a row and the upload stopped. Usually the person’s connection.', worry: 'Several in a day, or from different people — check Status and R2.' },
  'upload_stopped:check':      { kind: 'real', label: 'Upload stopped · security check failed', means: 'The Cloudflare check (Turnstile) didn’t go through.', worry: 'A run of them — Turnstile keys or a Cloudflare outage.' },
  'upload_stopped:refused':    { kind: 'real', label: 'Upload stopped · Refueler refused it', means: 'The Worker or R2 said no (bad link, limit, server error).', worry: 'Any. Look at the detail lines just before it.' },
  'upload_stopped:missing':    { kind: 'real', label: 'Upload stopped · parts didn’t arrive', means: 'Finishing found parts missing in R2.', worry: 'Any — parts were acknowledged but not stored.' },
  'upload_stopped:unfinished': { kind: 'real', label: 'Upload stopped · finishing failed', means: 'Everything was sent but the finish step failed; Try again finishes it.', worry: 'More than one a day.' },
  'upload_stopped:browser':    { kind: 'real', label: 'Upload stopped · error in the browser', means: 'Something broke in the page itself (out of memory, a code fault).', worry: 'Any — read the message; it may be a bug.' },
  'upload_stopped':            { kind: 'real', label: 'Upload stopped · error in the browser', means: 'Older form of the line above.', worry: 'Any — read the message.' },
  'upload_stopped:changed':    { kind: 'expected', label: 'Upload stopped · a different file was picked', means: REFUSED_RESUME, worry: 'Never by itself.' },
  'upload_stopped:gone':       { kind: 'expected', label: 'Upload stopped · nothing left to continue', means: 'The saved upload had expired or already finished.', worry: 'Never by itself.' },
  direct_put_err:      { kind: 'expected', label: 'Part retry · connection dropped', means: RETRY + ' Safari says “Load failed”.', worry: RETRY_WORRY },
  direct_put_timeout:  { kind: 'expected', label: 'Part retry · timed out', means: RETRY, worry: RETRY_WORRY },
  direct_put_5xx:      { kind: 'expected', label: 'Part retry · R2 server error', means: RETRY, worry: 'Many in an hour — R2 trouble; check Cloudflare status.' },
  direct_put_429:      { kind: 'expected', label: 'Part retry · R2 asked us to slow down', means: RETRY, worry: RETRY_WORRY },
  resume_folder_changed: { kind: 'expected', label: 'Continue refused · folder had changed', means: REFUSED_RESUME, worry: 'Never by itself.' },
  resume_folder_tz:      { kind: 'expected', label: 'Continue refused · time zone changed', means: 'The device’s time zone changed, so the zip’s dates would differ. Refused as designed.', worry: 'Never by itself.' },
  resume_part_mismatch:  { kind: 'expected', label: 'Continue refused · file differs from what was sent', means: REFUSED_RESUME, worry: 'Never by itself.' },
  resume_chunk_count:    { kind: 'expected', label: 'Continue refused · file is a different size', means: REFUSED_RESUME, worry: 'Never by itself.' },
  resume_folder_size:    { kind: 'expected', label: 'Continue refused · folder zips to a different size', means: REFUSED_RESUME, worry: 'Never by itself.' },
  direct_put_403:   { kind: 'detail', label: 'Upload link refused (403)', means: 'R2 rejected a signed upload link. Followed by “Upload stopped · refused”.', worry: 'Any — signing or clock problem in the Worker.' },
  direct_put_4xx:   { kind: 'detail', label: 'Upload part refused (4xx)', means: 'R2 refused a part. Followed by “Upload stopped · refused”.', worry: 'Any.' },
  url_batch_fetch:  { kind: 'detail', label: 'Couldn’t fetch upload links', means: 'Connection dropped asking for the next links.', worry: 'Only with a stop line.' },
  url_batch_status: { kind: 'detail', label: 'Upload links refused', means: 'The Worker refused to hand out the next links.', worry: 'Any.' },
  credential_issue: { kind: 'detail', label: 'Upload pass refused', means: 'The Worker refused the upload pass. Followed by a check or refused stop.', worry: 'A run of them.' },
  initiate:         { kind: 'detail', label: 'Upload start refused', means: 'The Worker refused to start the transfer. Followed by a refused stop.', worry: 'Any.' },
  credential_dleq:  { kind: 'real', label: 'Upload pass proof didn’t check out', means: 'The browser rejected the mint’s signature proof (DLEQ).', worry: 'Any — mint key config or tampering. Urgent.' },
  turnstile_load:   { kind: 'real', label: 'Security check didn’t load', means: 'Turnstile’s script didn’t arrive in the gate page in 12 s; often a content blocker.', worry: 'A run of them from different browsers.' },
  gate_load:        { kind: 'real', label: 'Security check page didn’t load', means: 'The gate page (gate.share.refueler.io) didn’t answer 15 s after the press; often a content blocker or DNS filter.', worry: 'A run of them — check the gate is live (bin/ship-app.sh --prove).' },
  load_deps:        { kind: 'real', label: 'Page code failed to load', means: 'BLAKE3 or curve code couldn’t load, so nothing was sent.', worry: 'Any — check the last ship.' },
  folder_zip:       { kind: 'real', label: 'Couldn’t zip the folder', means: 'Zipping a picked folder failed in the browser.', worry: 'Repeats — memory or a file-name edge case.' },
  folder_read:      { kind: 'real', label: 'Couldn’t read a dropped folder', means: 'The browser wouldn’t list a dragged folder.', worry: 'Repeats.' },
  resume_folder_print: { kind: 'real', label: 'Couldn’t check the re-picked folder', means: 'Reading the folder to compare it failed.', worry: 'Repeats.' },
  resume_folder_zip:   { kind: 'real', label: 'Couldn’t re-zip the folder', means: 'Re-zipping to continue failed.', worry: 'Repeats.' },
  idb_write:        { kind: 'real', label: 'Couldn’t save the resume record', means: 'Browser storage refused a write (private mode, full disk).', worry: 'Repeats — continue won’t work for those people.' },
  idb_clear:        { kind: 'real', label: 'Couldn’t clear the resume record', means: 'Harmless leftover in browser storage.', worry: 'Rarely.' },
  permanent_record: { kind: 'real', label: 'Permanent record step failed', means: 'The date-seal step didn’t complete for a transfer.', worry: 'Any — that transfer has no seal.' },
  decrypt:          { kind: 'real', label: 'Download couldn’t decrypt', means: 'A part failed to decrypt, or the size didn’t match.', worry: 'Any — a broken link or a crypto bug.' },
  integrity_check_failed: { kind: 'real', label: 'Stored file failed its integrity check', means: 'The ciphertext didn’t match its recorded root.', worry: 'Any. Urgent.' },
  download_chunk_retry_exhausted: { kind: 'real', label: 'Download stopped after retries', means: 'A part wouldn’t download after every retry.', worry: 'Several in a day.' },
  download_unhandled: { kind: 'real', label: 'Download hit an unexpected error', means: 'Something in the download page threw.', worry: 'Any — read the message.' },
  part_count:       { kind: 'real', label: 'Link and stored file disagree', means: 'The link’s size doesn’t match the stored part count.', worry: 'Any — a mangled link or a bug.' },
  fsaa_picker_error:{ kind: 'real', label: 'Save picker failed', means: 'Chrome’s save dialog failed; the download fell back to memory.', worry: 'Repeats.' },
  receiver_setup:   { kind: 'real', label: 'Receiver page failed to set up', means: 'The download page couldn’t start.', worry: 'Any.' },
  // Share-Save-Blind-1 (10 Dec 2026)
  link_incomplete:  { kind: 'expected', label: 'Link opened without its key', means: 'A Share link arrived with nothing after the #. Most often a work mail scanner checking the link as it lands; sometimes a link cut short when pasted. The page shows “Link incomplete”.', worry: 'A recipient says the link wouldn’t open.' },
  in_app_browser:   { kind: 'expected', label: 'Link opened in an app’s own browser', means: 'Mail or social app browser (message: ios / android). The card asked them to copy the link into Safari or Chrome, as those browsers may not save files.', worry: 'Never by itself; read with a recipient’s report.' },
};
export function browserCode(ctx) {
  const c = String(ctx || '');
  if (Object.hasOwn(BROWSER_CODES, c)) return BROWSER_CODES[c];
  if (c.endsWith('_fetch')) return { kind: 'detail', label: 'Couldn’t reach Refueler', means: 'A request dropped; followed by “Upload stopped · couldn’t reach Refueler”.', worry: 'Only with a stop line.' };
  return { kind: 'real', label: c || 'Unlabelled', means: 'No explanation recorded for this code yet.', worry: 'Look at the message.' };
}

// What the Worker answered: { status, endpoint }.
export function workerCode(e) {
  const s = e.status, ep = e.endpoint;
  if (s === 410) return { kind: 'expected', key: `410 ${ep}`, label: 'Closed link reopened', means: 'Someone opened a link that was deleted after download or had run out of time.', worry: 'Never by itself.' };
  if (s === 404 && ep === 'meta') return { kind: 'expected', key: '404 meta', label: 'Unknown link opened', means: 'A link to a transfer that no longer exists (swept or mistyped).', worry: 'Hundreds an hour — someone guessing links.' };
  if (s === 401 && ep === 'auth') return { kind: 'expected', key: '401 auth', label: 'Wrong password tried', means: 'Someone opened a link with a password and typed it wrong.', worry: 'Hundreds an hour — someone guessing a password.' };
  if (s === 425) return { kind: 'expected', key: `425 ${ep}`, label: 'Link opened before the upload finished', means: 'The page waits and tries again by itself.', worry: 'Never by itself.' };
  if (s === 401 && String(ep).startsWith('admin')) return { kind: 'real', key: `401 ${ep}`, label: 'Admin key refused', means: 'A request to an admin route with a wrong or missing key.', worry: 'If it wasn’t you — someone is trying admin routes.' };
  if (s >= 500) return { kind: 'real', key: `${s} ${ep}`, label: `Server error on ${ep}`, means: 'The Worker failed while answering.', worry: 'Any.' };
  return { kind: 'real', key: `${s} ${ep}`, label: `${s} on ${ep}`, means: 'The Worker refused a request.', worry: 'Repeats, or a sudden run.' };
}
