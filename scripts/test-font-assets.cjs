// Offline check of vendored font provenance, signatures and local CSS URLs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '..');
const staticRoot = path.join(root, 'src/main/webapp/static');
const stylesheet = path.join(staticRoot, 'css/typography.css');
const css = fs.readFileSync(stylesheet, 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'docs/ui/font-sources/manifest.json'), 'utf8'));
const faces = [...css.matchAll(/@font-face\s*\{([\s\S]*?)\}/g)].map(match => match[1]);
const files = new Map(manifest.files.map(file => [path.resolve(staticRoot, file.path), file]));
const referenced = new Set();

assert.equal(new URL(manifest.cssSource).hostname, 'fonts.googleapis.com');
assert.equal(faces.length, files.size, 'every font face has one provenance entry');
assert.ok(!/url\(\s*['"]?https?:/i.test(css), 'runtime font CSS has no remote URLs');
for (const face of faces) {
  assert.match(face, /font-display:\s*swap\s*;/);
  assert.match(face, /unicode-range:\s*U\+/i);
  const relative = face.match(/src:\s*url\(([^)]+)\)/)?.[1];
  assert.ok(relative?.startsWith('../fonts/'), 'font URLs are relative local assets');
  const absolute = path.resolve(path.dirname(stylesheet), relative);
  assert.ok(files.has(absolute), `missing provenance for ${relative}`);
  const file = files.get(absolute);
  assert.equal(new URL(file.source).hostname, 'fonts.gstatic.com');
  const bytes = fs.readFileSync(absolute);
  assert.equal(bytes.subarray(0, 4).toString('ascii'), 'wOF2', `invalid font ${relative}`);
  assert.equal(bytes.length, file.bytes, `size changed for ${relative}`);
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), file.sha256, `hash changed for ${relative}`);
  referenced.add(absolute);
}
assert.equal(referenced.size, files.size, 'no duplicate or unused font entries');
for (const slug of ['noto-sans-sc', 'noto-serif-sc', 'titan-one', 'jetbrains-mono']) {
  const license = fs.readFileSync(path.join(staticRoot, 'fonts', slug, 'OFL.txt'), 'utf8');
  assert.match(license, /SIL Open Font License[,\s]+Version 1\.1/i);
}
const notoFaces = faces.filter(face => face.includes("font-family: 'Noto Sans SC'"));
const serifFaces = faces.filter(face => face.includes("font-family: 'Noto Serif SC'"));
const titanFaces = faces.filter(face => face.includes("font-family: 'Titan One'"));
assert.ok(notoFaces.length > 1, 'Chinese coverage uses full published unicode-range subsets');
assert.ok(serifFaces.length > 1, 'Chinese display serif uses full published unicode-range subsets');
assert.ok(titanFaces.length > 1, 'English display font keeps the published latin subsets');
const scifi = fs.readFileSync(path.join(staticRoot, 'css/scifi.css'), 'utf8');
const lanyard = fs.readFileSync(path.join(staticRoot, 'css/profile-lanyard.css'), 'utf8');
for (const [name, sheet] of [['typography', css], ['scifi', scifi]]) {
  assert.match(sheet, /--font-mono:\s*var\(--font-sans\)\s*;/, `${name} readout face aliases the sans stack`);
  assert.ok(!/--font-mono:[^;]*(monospace|JetBrains|Cascadia|Consolas)/i.test(sheet), `${name} keeps no terminal monospace readout face`);
}
assert.ok(!/monospace|JetBrains/i.test(lanyard), 'lanyard badge drops the monospace fallback');
console.log(`Font assets passed: ${files.size} local WOFF2 files, ${notoFaces.length} Noto Sans SC + ${serifFaces.length} Noto Serif SC + ${titanFaces.length} Titan One subsets, 4 OFL licenses, all hashes verified`);
