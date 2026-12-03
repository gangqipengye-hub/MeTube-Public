// History-free private engineering candidate; NOT a public release authorization.
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const gate=require('./check-release-assets.cjs');
const root=path.resolve(__dirname,'..');
const omit=new Set(['theme-artwork','theme-icons','brand-images','background-audio','source-rules']);
const marker='src/main/resources/metube-clean-template.flag',markerText='Always enable clean preview in this private candidate.\n';
const inventoryPath='docs/release/asset-inventory.json',manifestPath='CLEAN-SOURCE-CANDIDATE.json';
const exact=new Set([
 '.gitattributes','.gitignore','README.md','CONTRIBUTING.md','SECURITY.md','CHANGELOG.md','THIRD-PARTY-NOTICES.md','LICENSE',
 'Start-MeTube.cmd','Start-MeTube-Clean.cmd','Diagnose-MeTube.cmd','pom.xml','database.sql',
 'ui/build.mjs','ui/components.json','ui/jsconfig.json','ui/package.json','ui/package-lock.json',
 inventoryPath,'docs/release/dependency-licenses.md','docs/release/component-provenance.md','docs/release/source-only-build.md','docs/release/desktop-diagnostics.txt','docs/release/clean-preview.md','docs/release/quickstart-and-demo.md','docs/release/publication-gates.md','docs/release/desktop-first-start.txt','docs/release/offline-backup.md','docs/release/setup-recovery.md','docs/release/shared-video-storage.md','docs/ui/font-sources/manifest.json',
 'scripts/assets/mysql-8.4.8-english-errmsg.sys','src/main/webapp/static/vendor/hls.min.js',
 'src/main/webapp/static/licenses/react-MIT.txt','src/main/webapp/static/licenses/react-dom-MIT.txt','src/main/webapp/static/licenses/three-MIT.txt','src/main/webapp/static/licenses/react-bits-LICENSE.md',
 marker,'scripts/check-release-assets.cjs','scripts/export-clean-source.cjs','scripts/verify-candidate-output.cjs','scripts/verify-private-full-package.cjs','scripts/verify-private-full-output.cjs','scripts/collect-maven-review.cjs','scripts/audit-privacy-history.cjs',
 'scripts/verify-anime-regressions.cjs','scripts/lib/cdp.mjs','scripts/lib/test-credentials.mjs',
 'scripts/generate-demo-media.cjs','scripts/test-demo-media.cjs',
 'scripts/runtime-license-evidence.ps1','scripts/stage8-cleanup.ps1',
 'scripts/prepare-tools.ps1','scripts/package-windows.ps1','scripts/protect-build-data.ps1','scripts/setup-state.ps1','scripts/source-server-identity.ps1','scripts/local-db-probe.ps1','scripts/maven.ps1','scripts/migrate.ps1','scripts/setup.ps1','scripts/start-clean.ps1','scripts/start-db.ps1','scripts/start.ps1','scripts/stop.ps1','scripts/vendor-fonts.ps1'
]);
const removedComponents=new Set(['ui/src/components/SplitText.jsx','ui/src/components/AnimatedContent.jsx','ui/src/components/PixelTransition.jsx','ui/src/components/PixelTransition.css','ui/src/components/DepthCarousel.jsx','ui/src/components/DepthCarousel.css','ui/src/components/OrbitImages.jsx','ui/src/components/OrbitImages.css','ui/src/components/GlassSurface.jsx','ui/src/components/GlassSurface.css','ui/src/components/SoftAurora.jsx','ui/src/components/SoftAurora.css','ui/_rb/SoftAurora.json','ui/src/components/LightRays.jsx','ui/src/components/LightRays.css','ui/src/components/Lanyard.jsx','ui/src/components/Lanyard.css']);
function allowed(name){
 if(removedComponents.has(name))return false;
 if(typeof name!=='string'||!/^[a-zA-Z0-9_.\/-]+$/.test(name)||name.split('/').some(s=>!s||s==='.'||s==='..'||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s)||s.endsWith('.')))return false;
 if(exact.has(name))return true;
 return /^(?:database\/migrations\/\d+_[\w.-]+\.sql|media\/(?:covers|music|videos)\/\.gitkeep|scripts\/test-[\w.-]+\.(?:cjs|mjs|ps1)|src\/(?:main|test)\/java\/[\w./-]+\.java|src\/main\/resources\/(?:application\.properties|mapper\/[\w.-]+\.xml)|src\/main\/webapp\/(?:WEB-INF\/\.gitkeep|static\/(?:[\w.-]+\.(?:html|css|js)|(?:js|css)\/[\w./-]+\.(?:js|css)|fonts\/(?:jetbrains-mono|noto-sans-sc|noto-serif-sc|titan-one)\/(?:OFL\.txt|[\w.-]+\.woff2)))|ui\/(?:src\/[\w./-]+\.(?:jsx?|mjs|css|json)|test\/[\w.-]+\.test\.mjs|third-party\/[\w.-]+\.md))$/.test(name);
}
// A self-consistent manifest must not silently omit the minimum build/review inputs.
const required=new Set(['README.md','THIRD-PARTY-NOTICES.md','pom.xml','database.sql','Start-MeTube-Clean.cmd','Diagnose-MeTube.cmd','src/main/java/cn/yingku/DesktopDiagnostics.java','src/test/java/cn/yingku/DesktopDiagnosticsFixture.java','src/test/java/cn/yingku/DesktopDiagnosticsTests.java','ui/package.json','ui/package-lock.json','ui/build.mjs','src/main/webapp/static/index.html',inventoryPath,marker,'docs/release/dependency-licenses.md','docs/release/component-provenance.md','docs/release/source-only-build.md','docs/release/desktop-diagnostics.txt','docs/release/publication-gates.md','docs/release/quickstart-and-demo.md','scripts/check-release-assets.cjs','scripts/export-clean-source.cjs','scripts/prepare-tools.ps1','scripts/package-windows.ps1','scripts/start-clean.ps1','scripts/start.ps1','scripts/stop.ps1','scripts/start-db.ps1','scripts/setup.ps1','scripts/setup-state.ps1','scripts/local-db-probe.ps1','scripts/migrate.ps1','scripts/maven.ps1','scripts/protect-build-data.ps1','src/main/java/cn/yingku/LocalServer.java','src/test/java/cn/yingku/LocalServerTests.java','src/main/java/cn/yingku/SourceStopRequest.java','src/main/java/cn/yingku/DesktopLauncher.java','src/test/java/cn/yingku/SourceStopRequestTests.java','scripts/test-desktop-package.ps1','scripts/test-packaged-browser.mjs','scripts/test-packaged-upgrade.mjs','scripts/test-cdp-reload.mjs','scripts/test-release-gates.cjs','scripts/test-first-start.cjs','scripts/source-server-identity.ps1','scripts/test-source-server-identity.ps1','scripts/test-offline-tools.ps1','scripts/stage8-cleanup.ps1','scripts/test-stage8-cleanup.ps1','scripts/verify-candidate-output.cjs','scripts/test-candidate-output.cjs','scripts/verify-private-full-package.cjs','scripts/verify-private-full-output.cjs','scripts/test-private-full-package.cjs','scripts/test-private-full-output.cjs','scripts/collect-maven-review.cjs','scripts/test-maven-review.cjs','scripts/runtime-license-evidence.ps1','scripts/test-runtime-license-evidence.ps1','scripts/test-package-notices.ps1','scripts/test-vendor-provenance.cjs','scripts/test-runtime-inventory.ps1','docs/release/desktop-first-start.txt','docs/release/offline-backup.md','docs/release/setup-recovery.md','docs/release/shared-video-storage.md']);
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function listFiles(dir){
 const files=[];
 function walk(current,rel){
  if(fs.lstatSync(current).isSymbolicLink())throw Error('Linked candidate entry');
  for(const e of fs.readdirSync(current,{withFileTypes:true})){
   const name=rel?rel+'/'+e.name:e.name,p=path.join(current,e.name);
   if(e.isSymbolicLink())throw Error('Linked candidate entry');
   if(e.isDirectory()){
    if(name.split('/').some(s=>s.startsWith('.')||['node_modules','target'].includes(s)))throw Error('Forbidden candidate directory: '+name);
    walk(p,name);
   }else if(e.isFile())files.push(name);else throw Error('Unsupported candidate entry');
  }
 }
 walk(dir,'');return files.sort();
}
function verify(dir){
 const actual=listFiles(dir);
 if(!actual.includes(manifestPath))throw Error('Missing candidate manifest');
 const m=JSON.parse(fs.readFileSync(path.join(dir,manifestPath),'utf8'));
 if(m.schemaVersion!==1||m.publicationApproved!==false||typeof m.sourceCommit!=='string'||!/^[a-f0-9]{40}$/.test(m.sourceCommit)||!Array.isArray(m.files))throw Error('Invalid candidate manifest');
 const listed=new Map(),folded=new Set();
 for(const e of m.files){
  if(!allowed(e.path)||listed.has(e.path)||folded.has(e.path.toLowerCase())||!/^[a-f0-9]{64}$/.test(e.sha256)||!Number.isSafeInteger(e.bytes)||e.bytes<0)throw Error('Invalid candidate entry');
  listed.set(e.path,e);folded.add(e.path.toLowerCase());
 }
 for(const name of required)if(!listed.has(name))throw Error('Missing required candidate file: '+name);
 for(const name of actual){
  if(name===manifestPath)continue;
  const e=listed.get(name);if(!e)throw Error('Unlisted candidate file: '+name);
  const bytes=fs.readFileSync(path.join(dir,name));
  if(bytes.length!==e.bytes||digest(bytes)!==e.sha256)throw Error('Candidate file changed: '+name);
  listed.delete(name);
 }
 if(listed.size)throw Error('Candidate file missing');
 const inventory=JSON.parse(fs.readFileSync(path.join(dir,inventoryPath),'utf8'));
 gate.assertProjectReviewSchema(inventory);
 for(const group of inventory.groups)if(omit.has(group.id)&&group.assets.length)throw Error('Private asset group present');
 const result=gate.inspect(dir,inventory);
 if(fs.readFileSync(path.join(dir,marker),'utf8')!==markerText)throw Error('Missing immutable clean profile');
 return {files:m.files.length,assets:result.assets,blockers:result.blockers.length};
}
function git(repo,args,opts={}){
 return execFileSync('git',['-C',repo,...args],{maxBuffer:256*1024*1024,windowsHide:true,...opts});
}
function create(repo,requested){
 repo=fs.realpathSync(repo);
 const parent=fs.realpathSync(path.dirname(path.resolve(requested))),dir=path.join(parent,path.basename(path.resolve(requested)));
 const relative=path.relative(repo,dir);
 if(relative===''||(!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative)))throw Error('Candidate must be outside repository');
 if(fs.existsSync(dir))throw Error('Candidate directory must not exist');
 const sha=git(repo,['rev-parse','HEAD']).toString().trim();
 if(!/^[a-f0-9]{40}$/.test(sha))throw Error('Invalid Git commit');
 const selected=git(repo,['ls-tree','-rz','--full-tree',sha]).toString('utf8').split('\0').filter(Boolean).map(row=>{
  const m=/^(\d+) (\w+) ([a-f0-9]{40})\t(.+)$/.exec(row);
  if(!m)throw Error('Invalid tree entry');
  return {mode:m[1],type:m[2],sha:m[3],name:m[4]};
 }).filter(e=>allowed(e.name)&&e.name!==marker);
 const folded=new Set();
 for(const e of selected){
  if(e.type!=='blob'||!['100644','100755'].includes(e.mode)||folded.has(e.name.toLowerCase()))throw Error('Unsafe candidate tree entry');
  folded.add(e.name.toLowerCase());
 }
 const inventory=JSON.parse(git(repo,['show',sha+':'+inventoryPath]).toString('utf8'));
 gate.assertProjectReviewSchema(inventory);
 const disallowed=new Set(inventory.groups.filter(g=>omit.has(g.id)).flatMap(g=>g.assets.map(a=>a.path)));
 if(selected.some(e=>disallowed.has(e.name)))throw Error('Private asset selected by allowlist');
 const sanitized={...inventory,groups:inventory.groups.map(g=>omit.has(g.id)?{...g,assets:[]}:g)};
 // Read all selected immutable blobs in one Git process; never copy the dirty worktree.
 const raw=git(repo,['cat-file','--batch'],{input:selected.map(e=>e.sha+'\n').join('')});
 let offset=0;
 fs.mkdirSync(dir,{recursive:false});
 try{
  const records=[];
  function write(name,bytes){
   const p=path.join(dir,name);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,bytes,{flag:'wx'});
   records.push({path:name,bytes:bytes.length,sha256:digest(bytes)});
  }
  for(const e of selected){
   const end=raw.indexOf(10,offset);if(end<0)throw Error('Truncated Git blob header');
   const h=raw.subarray(offset,end).toString('ascii').split(' '),size=Number(h[2]);
   if(h[0]!==e.sha||h[1]!=='blob'||!Number.isSafeInteger(size)||size<0||end+size+1>=raw.length)throw Error('Invalid Git blob');
   const bytes=raw.subarray(end+1,end+1+size);offset=end+size+2;
   if(raw[offset-1]!==10||gate.gitBlobSha(bytes)!==e.sha)throw Error('Git blob integrity error');
   write(e.name,e.name===inventoryPath?Buffer.from(JSON.stringify(sanitized,null,2)+'\n'):bytes);
  }
  if(offset!==raw.length)throw Error('Unexpected Git blob data');
  write(marker,Buffer.from(markerText));
  fs.writeFileSync(path.join(dir,manifestPath),JSON.stringify({schemaVersion:1,publicationApproved:false,sourceCommit:sha,files:records.sort((a,b)=>a.path.localeCompare(b.path))},null,2)+'\n',{flag:'wx'});
  return verify(dir);
 }catch(error){fs.rmSync(dir,{recursive:true,force:true});throw error;}
}
if(require.main===module){
 try{
  const [mode,dir,...extra]=process.argv.slice(2);
  if(!dir||extra.length||!['--create','--verify'].includes(mode))throw Error('Usage: node scripts/export-clean-source.cjs --create|--verify <new external directory>');
  const result=mode==='--create'?create(root,dir):verify(path.resolve(dir));
  console.log('PRIVATE clean source candidate verified: '+JSON.stringify(result)+'; no distribution approval.');
 }catch(error){console.error(error.message);process.exitCode=1;}
}
module.exports={allowed,create,verify};
