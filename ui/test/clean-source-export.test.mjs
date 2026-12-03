import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import exporter from '../../scripts/export-clean-source.cjs';
import gate from '../../scripts/check-release-assets.cjs';
test('source export reads committed allowlisted blobs, not private worktree',t=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'metube-export-test-'));t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
 const repo=path.join(temp,'repo'),out=path.join(temp,'candidate');fs.mkdirSync(repo);
 const git=(...args)=>execFileSync('git',['-C',repo,...args],{stdio:'pipe'});
 git('init');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');
 const write=(name,data)=>{const p=path.join(repo,name);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,data);};
 const privateAsset='src/main/webapp/static/images/metube/private.jpg',vendor='src/main/webapp/static/vendor/hls.min.js';
 const entry=(p,content)=>({path:p,bytes:Buffer.byteLength(content),gitBlobSha:gate.gitBlobSha(Buffer.from(content))});
 const pending=id=>({id,reviewStatus:'pending',evidence:[]});
 const inventory={schemaVersion:1,reviews:['project-license','react-bits','gsap','dependencies','mysql-jdk','history','demo-media'].map(pending),groups:[
 {id:'theme-artwork',reviewStatus:'pending',evidence:[],assets:[entry(privateAsset,'private')]},
 {id:'vendored-player',reviewStatus:'pending',evidence:[],assets:[entry(vendor,'vendor')]},
 ...['theme-icons','brand-images','background-audio','mysql-catalog','source-rules'].map(id=>({...pending(id),assets:[]}))]};
 write('docs/release/asset-inventory.json',JSON.stringify(inventory));write(privateAsset,'private');write(vendor,'vendor');
 // Independent fixture baseline: do not derive it from the exporter under test.
 // The inventory and generated clean marker are handled separately.
 for(const name of [
  'THIRD-PARTY-NOTICES.md','pom.xml','database.sql','Start-MeTube-Clean.cmd',
  'Diagnose-MeTube.cmd','src/main/java/cn/yingku/DesktopDiagnostics.java','src/test/java/cn/yingku/DesktopDiagnosticsFixture.java','src/test/java/cn/yingku/DesktopDiagnosticsTests.java','docs/release/component-provenance.md','docs/release/source-only-build.md','docs/release/desktop-diagnostics.txt','scripts/verify-private-full-package.cjs','scripts/verify-private-full-output.cjs','scripts/test-private-full-package.cjs','scripts/test-private-full-output.cjs',
  'ui/package.json','ui/package-lock.json','ui/build.mjs','src/main/webapp/static/index.html',
  'docs/release/dependency-licenses.md','docs/release/publication-gates.md','docs/release/quickstart-and-demo.md',
  'scripts/check-release-assets.cjs','scripts/export-clean-source.cjs','scripts/prepare-tools.ps1',
  'scripts/package-windows.ps1','scripts/start-clean.ps1','scripts/start.ps1','scripts/stop.ps1','scripts/start-db.ps1','scripts/setup.ps1','scripts/setup-state.ps1','scripts/local-db-probe.ps1','scripts/migrate.ps1','scripts/maven.ps1','scripts/protect-build-data.ps1','src/main/java/cn/yingku/LocalServer.java','src/test/java/cn/yingku/LocalServerTests.java','src/main/java/cn/yingku/SourceStopRequest.java','src/main/java/cn/yingku/DesktopLauncher.java','src/test/java/cn/yingku/SourceStopRequestTests.java','scripts/test-desktop-package.ps1',
  'scripts/test-packaged-browser.mjs','scripts/test-packaged-upgrade.mjs','scripts/test-cdp-reload.mjs','scripts/test-release-gates.cjs','scripts/test-first-start.cjs','scripts/source-server-identity.ps1','scripts/test-source-server-identity.ps1','scripts/test-offline-tools.ps1','scripts/stage8-cleanup.ps1','scripts/test-stage8-cleanup.ps1','scripts/verify-candidate-output.cjs','scripts/test-candidate-output.cjs','scripts/collect-maven-review.cjs','scripts/test-maven-review.cjs','scripts/runtime-license-evidence.ps1','scripts/test-runtime-license-evidence.ps1',
  'scripts/test-package-notices.ps1','scripts/test-vendor-provenance.cjs','scripts/test-runtime-inventory.ps1','docs/release/desktop-first-start.txt','docs/release/offline-backup.md','docs/release/setup-recovery.md','docs/release/shared-video-storage.md'
 ])write(name,'fixture '+name);
 write('README.md','committed readme');write('docs/lab-report/private.md','private class assignment');write('.local/private.txt','secret');write('media/videos/private.mp4','private media');
 git('add','.');git('commit','-m','fixture');write('README.md','dirty readme');write('.tools/secret','untracked');
 const result=exporter.create(repo,out);assert.equal(result.assets,1);assert.equal(result.blockers,15);
 assert.equal(fs.readFileSync(path.join(out,'README.md'),'utf8'),'committed readme');
 for(const name of ['.git','.local','.tools','docs/lab-report',privateAsset,'media/videos/private.mp4'])assert(!fs.existsSync(path.join(out,name)));
 assert.throws(()=>exporter.create(repo,out),/must not exist/);
 assert.throws(()=>exporter.create(repo,path.join(repo,'bad')),/outside repository/);
 for(const removed of ['ui/src/components/SplitText.jsx','ui/src/components/AnimatedContent.jsx','ui/src/components/PixelTransition.jsx','ui/src/components/PixelTransition.css','ui/src/components/DepthCarousel.jsx','ui/src/components/DepthCarousel.css','ui/src/components/OrbitImages.jsx','ui/src/components/OrbitImages.css','ui/src/components/GlassSurface.jsx','ui/src/components/GlassSurface.css','ui/src/components/SoftAurora.jsx','ui/src/components/SoftAurora.css','ui/_rb/SoftAurora.json','ui/src/components/LightRays.jsx','ui/src/components/LightRays.css','ui/src/components/Lanyard.jsx','ui/src/components/Lanyard.css']){
  assert.equal(exporter.allowed(removed),false,'removed P2/P3/unused component excluded from candidate export: '+removed);
 }
 fs.writeFileSync(path.join(out,'README.md'),'modified');assert.throws(()=>exporter.verify(out),/changed/);
 fs.writeFileSync(path.join(out,'README.md'),'committed readme');
 // Even an internally consistent manifest cannot authorize a missing required file.
 const manifestPath=path.join(out,'CLEAN-SOURCE-CANDIDATE.json'),manifestBytes=fs.readFileSync(manifestPath);
 const noticePath=path.join(out,'THIRD-PARTY-NOTICES.md'),noticeBytes=fs.readFileSync(noticePath);
 const manifest=JSON.parse(manifestBytes);
 manifest.files=manifest.files.filter(e=>e.path!=='THIRD-PARTY-NOTICES.md');
 fs.unlinkSync(noticePath);fs.writeFileSync(manifestPath,JSON.stringify(manifest));
 assert.throws(()=>exporter.verify(out),/Missing required candidate file: THIRD-PARTY-NOTICES\.md/);
 fs.writeFileSync(noticePath,noticeBytes);fs.writeFileSync(manifestPath,manifestBytes);
 assert.equal(exporter.verify(out).assets,1);
 // An internally rehashed export must not omit a source lifecycle input.
 for(const name of ['scripts/stage8-cleanup.ps1','scripts/test-stage8-cleanup.ps1','src/test/java/cn/yingku/LocalServerTests.java','scripts/start.ps1','scripts/stop.ps1','src/main/java/cn/yingku/SourceStopRequest.java','scripts/collect-maven-review.cjs','Diagnose-MeTube.cmd','src/main/java/cn/yingku/DesktopDiagnostics.java','src/test/java/cn/yingku/DesktopDiagnosticsFixture.java','src/test/java/cn/yingku/DesktopDiagnosticsTests.java','docs/release/component-provenance.md','docs/release/source-only-build.md','docs/release/desktop-diagnostics.txt','scripts/verify-private-full-package.cjs','scripts/verify-private-full-output.cjs','scripts/test-private-full-package.cjs','scripts/test-private-full-output.cjs']){
  const p=path.join(out,name),bytes=fs.readFileSync(p),changed=JSON.parse(manifestBytes);
  changed.files=changed.files.filter(e=>e.path!==name);fs.unlinkSync(p);fs.writeFileSync(manifestPath,JSON.stringify(changed));
  assert.throws(()=>exporter.verify(out),error=>error.message==='Missing required candidate file: '+name);
  fs.writeFileSync(p,bytes);fs.writeFileSync(manifestPath,manifestBytes);
 }
 // Even a rehashed inventory cannot make a required review disappear.
 const inventoryPath=path.join(out,'docs/release/asset-inventory.json');
 const originalInventory=fs.readFileSync(inventoryPath);
 const missing=JSON.parse(originalInventory);
 missing.reviews=missing.reviews.filter(r=>r.id!=='dependencies');
 const altered=Buffer.from(JSON.stringify(missing));
 fs.writeFileSync(inventoryPath,altered);
 const changed=JSON.parse(manifestBytes);
 const record=changed.files.find(r=>r.path==='docs/release/asset-inventory.json');
 record.bytes=altered.length;record.sha256=createHash('sha256').update(altered).digest('hex');
 fs.writeFileSync(manifestPath,JSON.stringify(changed));
 assert.throws(()=>exporter.verify(out),/Missing required publication review: dependencies/);
 fs.writeFileSync(inventoryPath,originalInventory);fs.writeFileSync(manifestPath,manifestBytes);
 assert.equal(exporter.verify(out).blockers,15);
 fs.mkdirSync(path.join(out,'.local'));assert.throws(()=>exporter.verify(out),/Forbidden candidate directory/);
});
