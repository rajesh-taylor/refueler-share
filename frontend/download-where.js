// ── frontend/download-where.js — where a saved file lands, and in-app browsers ──
// Born Share-Save-Blind-1 (10 Dec 2026), after a client's 700 MB folder reached 100 %
// and "Downloaded." on her phone and laptop but never appeared, with no report.
//
// Outside Chrome/Edge on a computer the page hands the file over with one link click
// and cannot learn whether the browser kept it. This module only reads the user agent
// to choose words; it never sends anything, never blocks a download.
//
//   inAppBrowser(ua) → 'ios' | 'android' | null — a mail or social app's own browser,
//                      which often drops a file handed over this way without a word.
//   whereItLands(ua) → one line for the finished screen: where the browser puts it.
// ─────────────────────────────────────────────────────────────────────────────

const IOS = /\b(iPhone|iPad|iPod)\b/;

// Apps that name themselves in their browser's user agent.
const NAMED_APP = /\b(FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|Line\/|Snapchat|MicroMessenger|GSA\/|Twitter|TikTok|musical_ly|Pinterest)/;

export function inAppBrowser(ua = '') {
  ua = String(ua);
  const ios = IOS.test(ua);
  if (NAMED_APP.test(ua)) return ios ? 'ios' : (/Android/.test(ua) ? 'android' : null);
  // Android WebView marks itself "; wv)".
  if (/Android/.test(ua) && /; wv\)/.test(ua)) return 'android';
  // iOS: Safari, Chrome, Firefox, Edge and Safari's in-app sheet all carry "Safari/";
  // a bare app browser (Gmail, Outlook and most mail apps) doesn't.
  if (ios && /AppleWebKit/.test(ua) && !/Safari\//.test(ua)) return 'ios';
  return null;
}

export const IN_APP_NOTE = {
  ios:     'This app’s own browser may not save files. To be sure, copy the link and open it in Safari.',
  android: 'This app’s own browser may not save files. To be sure, copy the link and open it in Chrome.',
};

// iPadOS Safari asks for the Mac page ("Macintosh" + touch); the caller passes touch.
export function whereItLands(ua = '', { touch = false, folder = false } = {}) {
  ua = String(ua);
  const ipad = /\biPad\b/.test(ua) || (/Macintosh/.test(ua) && touch);
  const what = folder ? 'the folder' : 'it';
  if (ipad || IOS.test(ua)) {
    return `On ${ipad ? 'iPad' : 'iPhone'}, ${what} is in the Files app, under Downloads — not in Photos.`
      + (folder ? ' Tap it there to unzip.' : '');
  }
  if (/Android/.test(ua)) return `${folder ? 'The folder' : 'It'} is in your Downloads folder.`;
  return `${folder ? 'The folder' : 'It'} is in your Downloads folder, unless your browser asked where to save it.`;
}

export const SAVE_AGAIN_NOTE = 'Not there? Save it again — it comes from this page, not the internet.';
