import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import checker from '../../scripts/check-public-source.cjs';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const manifestName = 'PUBLIC-SOURCE-MANIFEST.json';
const notices = [
  'LICENSE','THIRD-PARTY-NOTICES.md','src/main/resources/metube-clean-template.flag',
  'src/main/webapp/static/licenses/react-MIT.txt','src/main/webapp/static/licenses/react-dom-MIT.txt',
  'src/main/webapp/static/licenses/three-MIT.txt','src/main/webapp/static/licenses/react-bits-LICENSE.md',
  'src/main/webapp/static/licenses/hls-LICENSE.txt','src/main/webapp/static/licenses/Apache-2.0.txt',
  'src/main/webapp/static/licenses/scheduler-MIT.txt','ui/third-party/react-bits-LICENSE.md',
  'src/main/webapp/static/fonts/jetbrains-mono/OFL.txt','src/main/webapp/static/fonts/noto-sans-sc/OFL.txt',
  'src/main/webapp/static/fonts/noto-serif-sc/OFL.txt','src/main/webapp/static/fonts/titan-one/OFL.txt',
  'docs/ui/font-sources/manifest.json'
];
function put(root, name, bytes) {
  const file = path.join(root, name);
  fs.mkdirSync(path.dirname(file), {recursive:true});
  fs.writeFileSync(file, bytes);
}
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'metube-public-scope-'));
  t.after(() => fs.rmSync(root, {recursive:true, force:true}));
  for (const name of notices) put(root, name, fs.readFileSync(path.join(project, name)));
  put(root, '.gitignore', '/target/\n/.local/\n/ui/node_modules/\n.env\n');
  put(root, 'src/main/example.js', 'export const example = true;\n');
  put(root, 'docs/release/public-guide.md', '# Public source guide\n');
  return root;
}
const readManifest = root => JSON.parse(fs.readFileSync(path.join(root, manifestName), 'utf8'));

test('source manifest includes docs/release and reviewed fonts, excludes local build products, and carries no private metadata', t => {
  const root = fixture(t);
  const font = 'src/main/webapp/static/fonts/jetbrains-mono/jetbrains-mono-000.woff2';
  put(root, font, fs.readFileSync(path.join(project, font)));
  for (const name of ['target/build.log','.local/application.properties','ui/node_modules/fixture/index.js','release/private.zip'])
    put(root, name, 'Local-only fixture data\n');
  const result = checker.writeManifest(root);
  assert.equal(result.fonts, 1);
  assert.deepEqual(Object.keys(readManifest(root)).sort(), ['files','schemaVersion']);
  const paths = readManifest(root).files.map(x => x.path);
  assert(paths.includes('docs/release/public-guide.md'));
  assert(paths.includes(font));
  assert(!paths.some(x => /^(?:target|\.local|release|ui\/node_modules)\//.test(x)));
  assert.deepEqual(checker.verify(root), result);
});

test('a real CMD and all distribution text verify across LF and CRLF checkouts while non-line-ending changes fail', t => {
  const root = fixture(t);
  const command = 'Start-MeTube-Clean.cmd';
  const font = 'src/main/webapp/static/fonts/jetbrains-mono/jetbrains-mono-000.woff2';
  for (const name of [command, '.gitattributes', font]) put(root, name, fs.readFileSync(path.join(project, name)));
  for (const record of checker.scan(root).records) if (record.contentEncoding === 'utf8-lf') {
    const file = path.join(root, record.path);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
  }
  const result = checker.writeManifest(root), manifest = readManifest(root);
  const commandRecord = manifest.files.find(f => f.path === command);
  const fontRecord = manifest.files.find(f => f.path === font);
  const commandLf = fs.readFileSync(path.join(root, command));
  const fontBytes = fs.readFileSync(path.join(root, font));
  assert.equal(commandRecord.contentEncoding, 'utf8-lf');
  assert.equal(commandRecord.bytes, commandLf.length);
  assert.equal(fontRecord.contentEncoding, 'binary');
  assert.equal(fontRecord.bytes, fontBytes.length);
  for (const record of manifest.files) if (record.contentEncoding === 'utf8-lf') {
    const file = path.join(root, record.path);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\n/g, '\r\n'));
  }
  put(root, manifestName, fs.readFileSync(path.join(root, manifestName), 'utf8').replace(/\n/g, '\r\n'));
  assert(fs.readFileSync(path.join(root, command)).includes(Buffer.from('\r\n')));
  assert.deepEqual(fs.readFileSync(path.join(root, font)), fontBytes);
  assert.deepEqual(checker.verify(root), result);
  const commandCrlf = fs.readFileSync(path.join(root, command));
  put(root, command, Buffer.concat([commandCrlf, Buffer.from('REM changed content\r\n')]));
  assert.throws(() => checker.verify(root), /Source content changed/);
  put(root, command, commandCrlf);
  const sample = 'src/main/example.js', sampleBytes = fs.readFileSync(path.join(root, sample));
  put(root, sample, Buffer.concat([Buffer.from([0xef,0xbb,0xbf]), sampleBytes]));
  assert.throws(() => checker.verify(root), /Source content changed/);
  put(root, sample, sampleBytes);
  for (const record of manifest.files) if (record.contentEncoding === 'utf8-lf') {
    const file = path.join(root, record.path);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
  }
  assert.deepEqual(checker.verify(root), result);
});

test('known unapproved content is rejected after renaming without redistributing a real private asset', t => {
  const root = fixture(t);
  const artwork = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><title>Synthetic review fixture</title></svg>\n');
  // Additional restrictions exercise the same production content check without exposing original art.
  const digest = createHash('sha1').update('blob ' + artwork.length + '\0').update(artwork).digest('hex');
  put(root, 'src/main/renamed-helper.js', artwork);
  assert.throws(() => checker.writeManifest(root, {additionalBlockedBlobs:[digest]}), /Unapproved original content/);
  put(root, 'src/main/renamed-helper.js', artwork.toString('utf8').replace(/\n/g, '\r\n'));
  assert.throws(() => checker.writeManifest(root, {additionalBlockedBlobs:[digest]}), /Unapproved original content/);
});

test('linked source entries cannot pull external files into a public manifest', t => {
  const root = fixture(t);
  try { fs.symlinkSync(path.join(os.tmpdir(), 'synthetic-external-target'), path.join(root, 'linked-note.txt')); }
  catch (e) { if (['EPERM','EACCES'].includes(e.code)) { t.skip('Symlink creation is unavailable'); return; } throw e; }
  assert.throws(() => checker.writeManifest(root), /Linked source entry/);
});

test('private asset paths, private documents, runtime media and renamed executables are rejected', t => {
  const cases = [
    ['src/main/webapp/static/images/placeholder.txt','synthetic'],
    ['src/main/webapp/static/audio/placeholder.txt','synthetic'],
    ['icons/placeholder.txt','synthetic'],
    ['src/main/resources/anime-default-rules/fixture.json','{}'],
    ['docs/integration/private.json','{}'],
    ['docs/lab-report/private.md','synthetic'],
    ['media/videos/fixture.txt','synthetic'],
    ['lib/runtime.dll','synthetic'],
    ['src/main/renamed-runtime.js',Buffer.from([0x4d,0x5a,0,0,0,0])]
  ];
  for (const [name, value] of cases) {
    const root = fixture(t);
    put(root, name, value);
    assert.throws(() => checker.writeManifest(root), /Private asset|Runtime media|Binary, media|Renamed binary/);
  }
});

test('extra files, missing files and changed bytes fail verification', t => {
  const root = fixture(t);
  checker.writeManifest(root);
  put(root, 'src/main/unreviewed.js', 'new code\n');
  assert.throws(() => checker.verify(root), /Unlisted source file/);
  fs.unlinkSync(path.join(root, 'src/main/unreviewed.js'));
  const file = path.join(root, 'src/main/example.js'), original = fs.readFileSync(file);
  fs.unlinkSync(file);
  assert.throws(() => checker.verify(root), /Listed source file missing/);
  fs.writeFileSync(file, Buffer.from('export const example = false;\n'));
  assert.throws(() => checker.verify(root), /Source content changed/);
  fs.writeFileSync(file, original);
  assert.doesNotThrow(() => checker.verify(root));
});

test('a rehashed distribution cannot drop the project, player, scheduler, Apache or font licenses', t => {
  for (const name of ['LICENSE','THIRD-PARTY-NOTICES.md','src/main/webapp/static/licenses/hls-LICENSE.txt',
    'src/main/webapp/static/licenses/Apache-2.0.txt','src/main/webapp/static/licenses/scheduler-MIT.txt',
    'src/main/webapp/static/fonts/noto-sans-sc/OFL.txt','src/main/resources/metube-clean-template.flag']) {
    const root = fixture(t);
    checker.writeManifest(root);
    fs.unlinkSync(path.join(root, name));
    assert.throws(() => checker.writeManifest(root), /Missing required notice or clean profile/);
  }
  const root = fixture(t);
  put(root, 'LICENSE', 'MIT License\nCopyright (c) 2026 Fixture\nPermission is hereby granted.\n');
  assert.throws(() => checker.writeManifest(root), /complete MIT license/);
});

test('replacing a third-party license or disguising a binary as a font cannot be approved by rehashing', t => {
  const root = fixture(t);
  put(root, 'src/main/webapp/static/licenses/scheduler-MIT.txt', 'MIT\n');
  assert.throws(() => checker.writeManifest(root), /Reviewed notice or font provenance changed/);
  put(root, 'src/main/webapp/static/licenses/scheduler-MIT.txt', fs.readFileSync(path.join(project, 'src/main/webapp/static/licenses/scheduler-MIT.txt')));
  put(root, 'src/main/webapp/static/fonts/jetbrains-mono/jetbrains-mono-000.woff2', Buffer.from('wOF2not-a-reviewed-font'));
  assert.throws(() => checker.writeManifest(root), /Unreviewed or changed font payload/);
});

test('manifest path traversal and private metadata are rejected before use', t => {
  const root = fixture(t);
  checker.writeManifest(root);
  const original = readManifest(root);
  const changed = JSON.parse(JSON.stringify(original));
  changed.files.push({path:'../outside.txt', contentEncoding:'utf8-lf', bytes:0, sha256:'0'.repeat(64)});
  put(root, manifestName, JSON.stringify(changed));
  assert.throws(() => checker.verify(root), /Unsafe source path/);
  put(root, manifestName, JSON.stringify({...original, sourceCommit:'a'.repeat(40)}));
  assert.throws(() => checker.verify(root), /Invalid public source manifest/);
});

test('Git-tracked ignored local credentials and build files are rejected even though the walker skips them', t => {
  for (const name of ['.local/private.env','target/config.env','ui/node_modules/fixture/config.json']) {
    const root = fixture(t);
    checker.writeManifest(root);
    put(root, name, 'password=SYNTHETIC_TEST_ONLY_NOT_A_REAL_CREDENTIAL\n');
    const git = (...args) => execFileSync('git', ['-C', root, ...args], {stdio:'pipe'});
    git('init','--quiet'); git('add','--force',name);
    assert.throws(() => checker.verify(root), /Excluded tracked path/);
    assert.throws(() => checker.writeManifest(root), /Excluded tracked path/);
  }
});

test('a tracked .env cannot enter a public manifest and no credential values are printed', t => {
  const root = fixture(t), sentinel = 'SYNTHETIC_ENV_VALUE_NOT_A_SECRET';
  put(root, '.env', 'API_KEY=' + sentinel + '\n');
  execFileSync('git', ['-C', root, 'init','--quiet']);
  execFileSync('git', ['-C', root, 'add','--force','.env']);
  assert.throws(() => checker.writeManifest(root), e => /Sensitive source path/.test(e.message) && !e.message.includes(sentinel));
});

