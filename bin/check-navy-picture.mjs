#!/usr/bin/env node
// Says whether Navy Office's sign-in picture is here before a Worker deploy (npm runs it as "predeploy").
// The picture is not in git, so a merge or a fresh clone won't bring it. Missing: a warning, never a stop,
// because the page is right without it. A picture that still carries camera data is refused.
import { readFileSync } from 'node:fs';
const FILE = new URL('../navy-office/img/sign-in.webp', import.meta.url);
let b;
try { b = readFileSync(FILE); } catch {
  console.warn('! Navy Office: the sign-in picture is MISSING (navy-office/img/sign-in.webp). The page will deploy with a plain ground.\n  The copy to use is in the private repo, strategy/docs/design/photos/.');
  process.exit(0);
}
if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') { console.error('✗ Navy Office: sign-in.webp is not a WebP file.'); process.exit(1); }
for (let i = 12; i + 8 <= b.length;) {               // RIFF chunks: name, size, bytes, padded to even
  const name = b.toString('latin1', i, i + 4), size = b.readUInt32LE(i + 4);
  if (name === 'EXIF' || name === 'XMP ') { console.error(`✗ Navy Office: sign-in.webp carries ${name.trim()} data (camera, date, perhaps place). Export it without.`); process.exit(1); }
  i += 8 + size + (size % 2);
}
console.log(`✓ Navy Office: sign-in picture here (${Math.round(b.length / 1024)} KB, no camera or location data)`);
