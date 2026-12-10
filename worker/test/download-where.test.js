/**
 * download-where.test.js — in-app browsers and where a saved file lands (Share-Save-Blind-1)
 *
 * Imports the browser's own frontend/download-where.js, as program-note.test.js does.
 */
import { describe, it, expect } from 'vitest';
import { inAppBrowser, whereItLands, IN_APP_NOTE } from '../../frontend/download-where.js';

const UA = {
  iosSafari:  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iosChrome:  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  iosWebView: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  iosInsta:   'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0',
  iosGoogle:  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/340.0.0 Mobile/15E148 Safari/604.1',
  ipadOS:     'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  androidChrome: 'Mozilla/5.0 (Linux; Android 15; Pixel 9a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidWv:  'Mozilla/5.0 (Linux; Android 15; Pixel 9a; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36',
  androidFb:  'Mozilla/5.0 (Linux; Android 15; Pixel 9a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 [FBAN/EMA;FBLC/en_GB;FBAV/400.0]',
  macSafari:  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  winEdge:    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
};

describe('inAppBrowser', () => {
  it('leaves real browsers alone', () => {
    for (const k of ['iosSafari', 'iosChrome', 'ipadOS', 'androidChrome', 'macSafari', 'winEdge'])
      expect(inAppBrowser(UA[k]), k).toBe(null);
  });
  it('catches a bare iOS app browser (Gmail, Outlook)', () => expect(inAppBrowser(UA.iosWebView)).toBe('ios'));
  it('catches named apps', () => {
    expect(inAppBrowser(UA.iosInsta)).toBe('ios');
    expect(inAppBrowser(UA.iosGoogle)).toBe('ios');
    expect(inAppBrowser(UA.androidFb)).toBe('android');
  });
  it('catches Android WebView', () => expect(inAppBrowser(UA.androidWv)).toBe('android'));
  it('copes with nothing', () => { expect(inAppBrowser()).toBe(null); expect(inAppBrowser(null)).toBe(null); });
  it('has a note for each answer', () => { expect(IN_APP_NOTE.ios).toMatch(/Safari/); expect(IN_APP_NOTE.android).toMatch(/Chrome/); });
});

describe('whereItLands', () => {
  it('iPhone: Files, not Photos', () => expect(whereItLands(UA.iosSafari)).toMatch(/^On iPhone, it is in the Files app, under Downloads — not in Photos\.$/));
  it('iPad that asks for the Mac page', () => expect(whereItLands(UA.ipadOS, { touch: true })).toMatch(/^On iPad,/));
  it('a folder on iPhone says to unzip', () => expect(whereItLands(UA.iosSafari, { folder: true })).toMatch(/the folder .* Tap it there to unzip\.$/));
  it('Android', () => expect(whereItLands(UA.androidChrome)).toBe('It is in your Downloads folder.'));
  it('a computer', () => expect(whereItLands(UA.macSafari, { folder: true })).toMatch(/^The folder is in your Downloads folder, unless/));
});
