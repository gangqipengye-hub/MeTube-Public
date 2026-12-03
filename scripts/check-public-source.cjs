// Current public source scope and integrity; this does not certify legal rights or secrets.
// Each record declares its hashed encoding: UTF-8 with CRLF normalized to LF,
// or original binary font bytes. `bytes` counts those same canonical bytes.
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const MANIFEST = 'PUBLIC-SOURCE-MANIFEST.json';
const MARKER = 'src/main/resources/metube-clean-template.flag';
const FONT_MANIFEST = 'docs/ui/font-sources/manifest.json';
const ROOT_EXCLUDED = new Set(['.git','target','node_modules','.local','.tools','.tmp','dist','release']);
const FAMILIES = '(?:jetbrains-mono|noto-sans-sc|noto-serif-sc|titan-one)';
const FONT_PATH = new RegExp('^src/main/webapp/static/fonts/' + FAMILIES + '/[A-Za-z0-9_.-]+\\.woff2$');
// Content identities only: no original private filenames, commit IDs or history.
const BLOCKED_ORIGINAL_BLOBS = new Set([
  "00e5585afe85290dda037117f7b30af6a27c36d8",
  "00fec78adfe32a496864c2191f6db1eec539c69f",
  "02771734da62ce238738fd02a71075f295ccd3ac",
  "03c918bc15c298f7215797cfa166bf2cbfe7e41a",
  "0462ca5d1bb7069f549dc0e4462c0f4f5579ad9c",
  "04fa34491034ff2478cdcde1a7ed2643e0f9cf44",
  "0562fbf691c1523f5757b2b87e533bf17864e028",
  "081f830a903f7da99c36e356cb96b100b227a5e4",
  "0a8012f06ed1b199cdc3b4ae63f5e59cdd25ba75",
  "0ea8a93ea7c59eb98c634391e28dab1654314a52",
  "1044d5b2f713cd8b7509a333f0db8469b588390d",
  "11fadaae4e3602bb3b30f23aacd5c6fc49300cc3",
  "1207de552499e370dca1943d81048c2c07529fec",
  "127ce4e3fb6a99d4d89bc01cd96d0e2184adffb7",
  "12bb004631b1b089c08715686dfcbf51fb59cb96",
  "148352984b58fb384100b7ee6f4a5e36bda818eb",
  "152f04b4b969e418d263d10302093dde914309d5",
  "1c41e1deee94657182a25e5703a354f59d4cb720",
  "1e37226a675537a86d88a4ec8f845cbf2300fd20",
  "2093d8d805e4678f2f7801c35b7117e0933fda28",
  "20e1edc6ef1bc0ffbe7a76abe868c7e9de547ede",
  "22faf8b584bc679bffd9beffe56d197ceabbeae8",
  "2311b488bf9ed588d32df6e42fe17dfeef454bdb",
  "242b9e119b93b790ca11f2b04b99342d9f7afc8a",
  "26523e8ac53df4fdd1234d575b2d9fa9d3e3d3e4",
  "2a0bb8b975bb870a0991ad48f196ab0faf649fa1",
  "2c05606d52b37776ccd151995ef9ce3a94627df5",
  "2c7f369ef0949da43715ecc80211d773e789f4b0",
  "2f7f29994b39c63decea8188f07f280c4c947240",
  "30431d8ecfbe8642712397f9b07d8c5da646398a",
  "34901f0635a9b7523d0ce4c4b56c1de81088251f",
  "34fb93b7238d1728bb585385a6cf13ce4528c8ca",
  "362baa820535a91cec2c2487cf58a68082f90d29",
  "371c7ab13d4f6ecf908c368954e5c6e2bf01576f",
  "3782d5a6872a17ffc36f42688afdb633de5da879",
  "3a9432d50bbae3bc250d318c37604e285d69d249",
  "3c643726733f40935db1884cbbd3008903bccc2a",
  "3d6a4c865e2f5460eabf1eee5fdd00e73591242b",
  "3dbd1d066f8eca1e5e9f5bc72f90a4fa821dd16b",
  "3dc814a254c336565fd252101a2817d5d5650429",
  "3e6f50efaa1e62bd6fe99b2f2787992b61ba3f4e",
  "4256ed31e168d699efbcf9a8249256e849894376",
  "42908a89a57ecd4c407111bdbe2acc3b9caf6bba",
  "466ba1f30e5226fa5605526ca412985510bb505e",
  "4805277a91b90c670b17810cfb4acdeb348efb77",
  "48da095cde039e0e8c9b0fa2c6a6e58f2311dc5f",
  "4ace853020921dd8ee00f7414c289aadefb4d8d4",
  "4c04d3d3c50f2f2009eaa2e263614c5fd8324c74",
  "4c3630f68fbae829b5f4cf44005be01375dee38b",
  "4c77dc3d07217985d8e84fc5b406f5e2b80f1c57",
  "4e1858b2524c08e09239bfb041789b5a33f62a2b",
  "51ed6dff53a86ef0bd2d544fc6ddf453b6417f45",
  "528d1d0f65f4df7381212c8909c9654619a42b1a",
  "52d19a147fdf1c60fea1b10c0224fadd7f91477c",
  "56381bb7de7c94cefca32cc60ae3f349416040bf",
  "56a6bef59bb093a623f9e528ccc05636014ee114",
  "57678f4508c683e7a16b54296143ccb9e5bc1f72",
  "5d73cd4f8f87067278a054f172c2466036d58bf6",
  "5e00bc7b69e94cd7015e581aaf2433f49046ff4b",
  "62a658f6cad637edd296aa85d37b11770091e2a5",
  "66f74c1d8eaf944692999098f8cdcb5dee0fd7f0",
  "67ff3725690c15afe58151ac04df6a4bbd6f4259",
  "6b3e91bc06a6780c8fcf3f1cd597d977dff3d267",
  "6d267103df423b6b1c0aa9282860196f27f35247",
  "70fa521757cda4ede600953e44a31c7549abf315",
  "72ceb2a1ac5077e8912ee61e2188b595aa2bc0ef",
  "73248313a191d0c28ae22246ab47e25faaeb9e9e",
  "754a157f3b2437b0c6f8f6c47d6cea20e2d23781",
  "7ab7fe34f3e3fb352a7b3383ea4ebb1673d05f8e",
  "7c3fe91cbe902bb1648e0341e34c91b2ddb001f5",
  "7c5480e07e6580b2d38d052cf77623a8e9e03b40",
  "7c984a2b306699bd2a08100e10a81c9b264ebbf6",
  "7d50cc403bd9db5f9b4088eb7bbfcd990e225162",
  "7e5eaa69fd6124de42562d8bea0b8fe882a6d684",
  "7edc10d9a527ea44ac1c57bf6a2b63146fd5ac91",
  "7fa7966fcb300b1be4f46c6bffb90668185c51b1",
  "7fecae0d8db8535dee6ce6b19abe40043ae2f3ac",
  "838736e65dbb1f22761a0ca793a9745eb33221c1",
  "84be33d9cdf7fff1b43bebd8a6a020d0825bad94",
  "8a7d6b1e032e393816727257040262db42729fd7",
  "8a9e27282bb43115ab7c03ea44ef846d5d3e3c6d",
  "8e682628454b96170b0236f476a535bbb36f3cde",
  "8f379a84465a904da67bb34b387f6926a79b8f68",
  "9292a7db66085b53d361f9cb6f90008e0780ee4b",
  "92a97a437f6069b0bb72c092e61ae9529a269205",
  "9571c628dafed96dc89729119ca31f3d7120db6f",
  "96cc9973b6580b606463afe49c2bdc523e4cf866",
  "97ce33559aa22f724b704455b3cc7bcb1cf0b523",
  "9d9aa19433cdf97aac92b53740e6d42843c1a189",
  "a2f3b4c64b2818d93f98ed093d826654ca0c1cba",
  "a47132163483d3bf1412833cc348bbd7452ddcce",
  "a4c5abe4d729a52c53939a78a971a9548658b41b",
  "a58fb266eb2a9297c9c854b99c894d16f626c0cf",
  "a5cb1937be81b0955207197979aa771cc544a06f",
  "a728f97d96a22ac6d5ce6bbeb6e940d59566a857",
  "a96a9d7104da38488ca875bce8d6683ac6b54cb2",
  "a972e7812d08d4b718cc8c8629dccdd3e87861ff",
  "ad6da27c5395564e0fc81c6cb2cf34eeb471264e",
  "b1dec529bef6a7460578fce54d5808332f9edb06",
  "b2cee4b4e8808013916ec80077b3e587244668d6",
  "b54c790c695cf6cb75162b012ac9a428f3471cae",
  "bb455af8b604e68072ecf5ea3fd3d3ddf5a81ea9",
  "bbd7e8d0ba2847f4c8196ffea8ba0d210b501931",
  "bc384f5665555728f9778cfca345bff6f8e78ce2",
  "bd436ea3a728108696af0e0db11052e8327a2e6f",
  "bfefb8f609a10d1f21ff3aadd72c0cf7602a4809",
  "c3a91a0e04c2d5de6870e6a2f2b2be16a4159902",
  "c43d961baf80d5f7a0b7a948e0c17701422b5034",
  "c4496d60b3e2afb347a531f8fa67efccf4581b70",
  "c4b173f85527bcc519a9bb4a2ef0eaea2fb9fae5",
  "c5c4daa9e494b8d5cad0c71e00b7803a3f8d53ff",
  "c7a45bb144b1e089f406fcff44b50bfca2c76c81",
  "c838ce552bea298fb94641fa92f81a39cb12e90a",
  "c83b42e09e197a40f7be540a7858198b89ae29c8",
  "cf7948b1da16bdeb8b29dccfa3d17775df923a90",
  "d838fa0904262e0f800098abd60233361312ead6",
  "da1e6884dc8a69fafd895f3a87d7795ed39bb5f5",
  "da6aa94a519ede3e628473b35ef642b27420e139",
  "de17fc1b72d7eb5976fd6d8fca417c5ccfe81744",
  "e42f891863c4cefda2995d2dd09142ce80c5f624",
  "e5d9b02b1387c0717483c3cd66e43a4327c0cf90",
  "e7b24c5dd3be16b279570971fb98a71cb35248ec",
  "e8e76db12e5325373382d9e5b16bbc63e6dd2f5c",
  "ebfacfc69622ce462185eb00396d57be5d988426",
  "ec0e5ef316c4258b0fb2f61c86463bd3feb82c9b",
  "f08f3685bae8873490d164ee91c9c8d8c7b2e541",
  "f162b02c26c4d5ae40e1948883a854d9f4625a67",
  "f47c3fada9c14a75d4b4cd0448493063fcd04c87",
  "f57875183f8adcbe3afceb0309e6a86194ae8a5d",
  "f7a50141eb65657daf9795a758d2ce5ac91eda50",
  "f8dc9472a8fe3e3ee777fefd955bbe810dede3f0",
  "fc1fd6fd9e33fcc67e3a897539e86227087ad3ca",
  "fd4df00bc37bbb7bef801b642c8d1819b7b3ba12",
  "fe8a0c3fe8610b7ec1f08e97e2dde22929b7b618",
  "ff73335af96ddf1a1041fdd65e8f7d31f928a5f2"
]);
// Keep the reviewed third-party texts and font provenance, allowing LF/CRLF.
const REVIEWED_TEXT = {
  "src/main/webapp/static/licenses/react-MIT.txt": "da6d3703ed11cbe42bd212c725957c98da23cbff1998c05fa4b3d976d1a58e93",
  "src/main/webapp/static/licenses/react-dom-MIT.txt": "da6d3703ed11cbe42bd212c725957c98da23cbff1998c05fa4b3d976d1a58e93",
  "src/main/webapp/static/licenses/three-MIT.txt": "bfe119ea4fd413f5f7ca3fcd63adb0c4a073ed39daa2fe7d3e6b769e21272601",
  "src/main/webapp/static/licenses/react-bits-LICENSE.md": "4bdd1fa59a6b7d5954bc3b213dbc34e455c635a94bbcecf9293553797d0fad02",
  "src/main/webapp/static/licenses/hls-LICENSE.txt": "ca8773cf798c7ed997d4dd7c8e23c348699f8d5b7462636694cc14de6cda12db",
  "src/main/webapp/static/licenses/Apache-2.0.txt": "074e6e32c86a4c0ef8b3ed25b721ca23aca83df277cd88106ef7177c354615ff",
  "src/main/webapp/static/licenses/scheduler-MIT.txt": "da6d3703ed11cbe42bd212c725957c98da23cbff1998c05fa4b3d976d1a58e93",
  "ui/third-party/react-bits-LICENSE.md": "4bdd1fa59a6b7d5954bc3b213dbc34e455c635a94bbcecf9293553797d0fad02",
  "src/main/webapp/static/fonts/jetbrains-mono/OFL.txt": "b2fe5e8987594e9ffd1d2ca52a2f5d73eb8335243893c5d6254b5ad69269591d",
  "src/main/webapp/static/fonts/noto-sans-sc/OFL.txt": "1c05c68c34f9708415aada51f17e1b0092d2cea709bf4a94cd38114f9e73d7d9",
  "src/main/webapp/static/fonts/noto-serif-sc/OFL.txt": "5e0da210fb04058a8c0087985d2d456b931c2579811a49655721d3cf0c36b6d6",
  "src/main/webapp/static/fonts/titan-one/OFL.txt": "61be7c29f4835e2be7243db12213d75d53ff028f29f4b493212a1688b1d3a1ba",
  "docs/ui/font-sources/manifest.json": "bdeddbd69fb92e9cb2ef14d84a7cae45fb0e406ce498a6671faa1441e62ab299"
};
const MIT_BODY = "Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the \"Software\"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.";
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const blobSha = bytes => crypto.createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
const excluded = name => ROOT_EXCLUDED.has(name.split('/')[0]) || name === 'ui/node_modules' || name.startsWith('ui/node_modules/');

function safePath(name) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9_./-]+$/.test(name) ||
      name.split('/').some(s => !s || s === '.' || s === '..' || s.endsWith('.') ||
        /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))) throw Error('Unsafe source path');
}
function allowedPath(name, isDirectory = false) {
  safePath(name);
  const lower = name.toLowerCase(), parts = lower.split('/'), leaf = parts.at(-1);
  if (parts.some(p => ['.git','.local','.tools','.tmp','node_modules'].includes(p)) ||
      ROOT_EXCLUDED.has(parts[0])) throw Error('Excluded source path: ' + name);
  if (/^(?:icons|src\/main\/webapp\/static\/(?:images|audio)|src\/main\/resources\/anime-default-rules|docs\/(?:integration|lab-report|modeling|private|internal|handoff))(?:\/|$)/i.test(name))
    throw Error('Private asset or document path: ' + name);
  if (lower === 'clean-source-candidate.json' || /^\.env(?:[.-].*)?$/i.test(leaf) ||
      /^(?:id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?|credentials(?:\.(?:json|txt|ya?ml))?|secrets(?:\.(?:json|txt|ya?ml))?)$/i.test(leaf))
    throw Error('Sensitive source path: ' + name);
  if (isDirectory) return;
  if (lower.startsWith('media/') && !/^media\/(?:covers|music|videos)\/\.gitkeep$/.test(lower))
    throw Error('Runtime media in source: ' + name);
  if (/\.(?:png|jpe?g|gif|webp|avif|ico|bmp|mp3|wav|ogg|flac|m4a|mp4|mkv|webm|mov|exe|dll|so|dylib|a|o|class|jar|war|jmod|sys|zip|7z|rar|tar|gz|tgz|xz|bz2|dmg|msi|deb|rpm|apk|aab|db|sqlite3?|log|pid|pem|pfx|p12|jks|keystore|key)$/i.test(name))
    throw Error('Binary, media or sensitive file in source: ' + name);
}
function inspectTracked(root, blocked) {
  if (!fs.existsSync(path.join(root, '.git'))) return 0;
  const data = execFileSync('git', ['-C', root, 'ls-files', '--stage', '-z'], {encoding:'utf8', maxBuffer:32*1024*1024, windowsHide:true});
  let count = 0;
  for (const row of data.split('\0').filter(Boolean)) {
    const match = /^(\d+) ([a-f0-9]{40,64}) ([0-3])\t(.+)$/.exec(row);
    if (!match) throw Error('Invalid tracked source entry');
    const [, mode, sha, stage, name] = match;
    safePath(name);
    if (excluded(name)) throw Error('Excluded tracked path: ' + name);
    allowedPath(name);
    if (!['100644','100755'].includes(mode) || stage !== '0') throw Error('Unsafe tracked mode or unresolved index: ' + name);
    if (blocked.has(sha)) throw Error('Unapproved original content in Git index: ' + name);
    if (!fs.existsSync(path.join(root, name))) throw Error('Tracked file missing from source: ' + name);
    count++;
  }
  return count;
}
function decoded(bytes, name) {
  try {
    if (bytes.includes(0)) throw Error();
    return new TextDecoder('utf-8', {fatal:true}).decode(bytes);
  } catch { throw Error('Non-text payload outside reviewed fonts: ' + name); }
}
function requirements(files) {
  for (const name of ['LICENSE','THIRD-PARTY-NOTICES.md', MARKER, ...Object.keys(REVIEWED_TEXT)])
    if (!files.has(name)) throw Error('Missing required notice or clean profile: ' + name);
  const license = decoded(files.get('LICENSE'), 'LICENSE').replace(/\s+/g, ' ').trim();
  const start = license.indexOf('Permission is hereby granted');
  if (!/^MIT License Copyright \(c\) \d{4}\b/.test(license) || start < 0 || license.slice(start) !== MIT_BODY)
    throw Error('Root LICENSE must contain the complete MIT license');
  if (!decoded(files.get('THIRD-PARTY-NOTICES.md'), 'THIRD-PARTY-NOTICES.md').trim())
    throw Error('Empty third-party notices');
  for (const [name, expected] of Object.entries(REVIEWED_TEXT)) {
    const normalized = decoded(files.get(name), name).replace(/\r\n/g, '\n');
    if (sha256(Buffer.from(normalized)) !== expected) throw Error('Reviewed notice or font provenance changed: ' + name);
  }
  if (decoded(files.get(MARKER), MARKER).replace(/\r\n/g, '\n') !== 'Always enable clean preview in this private candidate.\n')
    throw Error('Clean source profile changed');
}
function scan(root, {additionalBlockedBlobs = []} = {}) {
  root = path.resolve(root);
  if (fs.lstatSync(root).isSymbolicLink() || !fs.statSync(root).isDirectory()) throw Error('Source root must be a real directory');
  if (!Array.isArray(additionalBlockedBlobs) || additionalBlockedBlobs.some(h => !/^[a-f0-9]{40}$/.test(h)))
    throw Error('Invalid additional content denylist');
  // Optional policy extension can only add restrictions; it cannot replace the original denylist.
  const blocked = new Set([...BLOCKED_ORIGINAL_BLOBS, ...additionalBlockedBlobs]);
  const files = new Map(), folded = new Set();
  function walk(dir, relative) {
    for (const entry of fs.readdirSync(dir, {withFileTypes:true}).sort((a,b) => a.name < b.name ? -1 : 1)) {
      const name = relative ? relative + '/' + entry.name : entry.name, absolute = path.join(dir, entry.name);
      safePath(name);
      const stat = fs.lstatSync(absolute);
      if (stat.isSymbolicLink()) throw Error('Linked source entry: ' + name);
      if (excluded(name)) continue;
      if (folded.has(name.toLowerCase())) throw Error('Case-colliding source path: ' + name);
      folded.add(name.toLowerCase());
      allowedPath(name, stat.isDirectory());
      if (stat.isDirectory()) walk(absolute, name);
      else if (stat.isFile()) {
        if (name !== MANIFEST) files.set(name, fs.readFileSync(absolute));
      } else throw Error('Unsupported source entry: ' + name);
    }
  }
  walk(root, '');
  const trackedFiles = inspectTracked(root, blocked);
  requirements(files);
  const fontRecords = JSON.parse(decoded(files.get(FONT_MANIFEST), FONT_MANIFEST)).files;
  if (!Array.isArray(fontRecords)) throw Error('Invalid reviewed font manifest');
  const fonts = new Map(fontRecords.map(f => ['src/main/webapp/static/' + f.path, f]));
  const records = [];
  let fontCount = 0;
  for (const [name, bytes] of files) {
    if (blocked.has(blobSha(bytes))) throw Error('Unapproved original content, including renamed assets: ' + name);
    let content = bytes, contentEncoding = 'binary';
    if (FONT_PATH.test(name)) {
      const expected = fonts.get(name);
      if (!expected || bytes.length !== expected.bytes || sha256(bytes) !== expected.sha256 || bytes.subarray(0,4).toString('ascii') !== 'wOF2')
        throw Error('Unreviewed or changed font payload: ' + name);
      fontCount++;
    } else {
      if (/\.woff2?$/i.test(name)) throw Error('Font outside reviewed families: ' + name);
      const prefix = bytes.subarray(0,8).toString('latin1');
      if (/^(?:MZ|\x7fELF|PK\x03\x04|%PDF-|GIF8|RIFF|\x89PNG|\xff\xd8\xff)/.test(prefix))
        throw Error('Renamed binary or media payload: ' + name);
      decoded(bytes, name);
      // Buffer.toString preserves a UTF-8 BOM. Only CRLF pairs are normalized;
      // other bytes, including a BOM or lone CR, remain integrity-significant.
      content = Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'));
      contentEncoding = 'utf8-lf';
      if (blocked.has(blobSha(content))) throw Error('Unapproved original content, including renamed assets: ' + name);
    }
    if (/^media\//.test(name) && bytes.length) throw Error('Nonempty media placeholder: ' + name);
    records.push({path:name, contentEncoding, bytes:content.length, sha256:sha256(content)});
  }
  records.sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return {records, files:records.length, bytes:records.reduce((n,f) => n + f.bytes, 0), fonts:fontCount, trackedFiles};
}
function verify(root, options) {
  root = path.resolve(root);
  const file = path.join(root, MANIFEST);
  if (!fs.existsSync(file)) throw Error('Missing public source manifest; review then run --write-manifest');
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink() || !stat.isFile()) throw Error('Manifest must be a regular file');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!manifest || manifest.schemaVersion !== 1 || !Array.isArray(manifest.files) ||
      Object.keys(manifest).sort().join(',') !== 'files,schemaVersion') throw Error('Invalid public source manifest');
  const expected = new Map(), folded = new Set();
  for (const item of manifest.files) {
    if (!item || Object.keys(item).sort().join(',') !== 'bytes,contentEncoding,path,sha256') throw Error('Invalid public source manifest entry');
    safePath(item.path); allowedPath(item.path);
    if (item.path === MANIFEST || excluded(item.path) || expected.has(item.path) || folded.has(item.path.toLowerCase()) ||
        item.contentEncoding !== (FONT_PATH.test(item.path) ? 'binary' : 'utf8-lf') ||
        !Number.isSafeInteger(item.bytes) || item.bytes < 0 || !/^[a-f0-9]{64}$/.test(item.sha256))
      throw Error('Invalid public source manifest entry');
    expected.set(item.path, item); folded.add(item.path.toLowerCase());
  }
  const result = scan(root, options);
  for (const actual of result.records) {
    const prior = expected.get(actual.path);
    if (!prior) throw Error('Unlisted source file: ' + actual.path);
    if (prior.contentEncoding !== actual.contentEncoding || prior.bytes !== actual.bytes || prior.sha256 !== actual.sha256) throw Error('Source content changed: ' + actual.path);
    expected.delete(actual.path);
  }
  if (expected.size) throw Error('Listed source file missing: ' + expected.keys().next().value);
  const {records, ...summary} = result;
  return summary;
}
function writeManifest(root, options) {
  const result = scan(root, options);
  const file = path.join(path.resolve(root), MANIFEST);
  fs.writeFileSync(file, JSON.stringify({schemaVersion:1, files:result.records}, null, 2) + '\n');
  return verify(root, options);
}
if (require.main === module) {
  try {
    const args = process.argv.slice(2), mode = args[0] || '--verify';
    if (args.length > 1 || !['--verify','--write-manifest'].includes(mode)) throw Error('Usage: node scripts/check-public-source.cjs [--verify|--write-manifest]');
    const root = path.resolve(__dirname, '..');
    const result = mode === '--write-manifest' ? writeManifest(root) : verify(root);
    console.log('Public source scope and integrity verified: ' + JSON.stringify(result));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {scan, verify, writeManifest};

