const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {snapshot,assertSame,assertImage,sha256,realDirectory,parseArgs,isInside,completeHandoff,command,STAGES}=require('./verify-private-full-package.cjs');
const sha='a'.repeat(40);
test('Windows PowerShell child uses native module defaults', {skip:process.platform!=='win32'},()=>{
 const inherited=process.env.PSModulePath;
 const marker=path.join(os.tmpdir(),'metube-pwsh-module-path-fixture');
 process.env.PSModulePath=[marker,inherited].filter(Boolean).join(path.delimiter);
 try {
  const output=command('powershell.exe',['-NoProfile','-NonInteractive','-Command',
   '(Get-Command Get-FileHash -ErrorAction Stop).ModuleName; $env:PSModulePath'],{capture:true});
  assert.match(output,/Microsoft\.PowerShell\.Utility/);
  assert(!output.toLowerCase().includes(marker.toLowerCase()));
  assert(process.env.PSModulePath.includes(marker));
 } finally {
  if(inherited===undefined)delete process.env.PSModulePath;
  else process.env.PSModulePath=inherited;
 }
});
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'metube-full-fixture-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const image=path.join(root,'MeTube');
 for(const name of ['MeTube.exe','runtime/bin/java.exe','app/yingku.jar','app/mysql/bin/mysqld.exe','app/mysql/bin/mysql.exe','app/webapp/static/index.html','app/webapp/static/images/demo.svg','app/webapp/static/audio/demo.wav']){
  const file=path.join(image,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,'synthetic '+name);
 }
 return {root,image};
}
function zip(root,image,archive,extract){
 fs.mkdirSync(extract);
 if(process.platform==='win32'){
  execFileSync('tar.exe',['-a','-cf',archive,'-C',root,path.basename(image)]);
  execFileSync('tar.exe',['-xf',archive,'-C',extract]);
 }else{
  execFileSync('zip',['-qr',archive,path.basename(image)],{cwd:root});
  execFileSync('unzip',['-q',archive,'-d',extract]);
 }
}
function pendingZip(t){
 const {root,image}=fixture(t),pending=path.join(root,'pending'),output=path.join(root,'output'),extract=path.join(root,'extracted');
 fs.mkdirSync(pending);const archive=path.join(pending,'MeTube-private-full-'+sha.slice(0,12)+'.zip');zip(root,image,archive,extract);
 return {image,unpacked:path.join(extract,'MeTube'),pending,output,archive,sha,originalHash:sha256(archive),stages:[...STAGES],webappFiles:3,iconHash:null};
}
test('real ZIP extraction preserves the exact full image including original fixture assets',t=>{
 const f=pendingZip(t);assertSame(assertImage(f.image),assertImage(f.unpacked),'round trip');
 assert(fs.existsSync(path.join(f.unpacked,'app/webapp/static/images/demo.svg')));
 assert(fs.existsSync(path.join(f.unpacked,'app/webapp/static/audio/demo.wav')));
 const r=completeHandoff(f);assert.equal(r.publicationApproved,false);assert.equal(r.localChecksPassed,true);assert.equal(r.archive.sha256,f.originalHash);
 assert.deepEqual(fs.readdirSync(f.output).sort(),['LOCAL-VERIFICATION.json',r.archive.name,'PRIVATE-FULL-PREVIEW.txt','SHA256SUMS.txt'].sort());
 assert.equal(sha256(path.join(f.output,r.archive.name)),r.archive.sha256);
 assert.equal(fs.readFileSync(path.join(f.output,'SHA256SUMS.txt'),'utf8'),r.archive.sha256+'  '+r.archive.name+'\n');
 assert.equal(fs.existsSync(f.pending),false);
});
test('any changed, missing or extra image entry fails byte verification',t=>{
 const f=pendingZip(t),before=assertImage(f.image),file=path.join(f.unpacked,'app/webapp/static/images/demo.svg');
 fs.appendFileSync(file,'changed');assert.throws(()=>assertSame(before,assertImage(f.unpacked),'compare'),/mismatch/);
 fs.unlinkSync(file);assert.throws(()=>assertSame(before,assertImage(f.unpacked),'compare'),/count/);
 fs.mkdirSync(path.join(f.unpacked,'extra'));assert.throws(()=>assertSame(before,assertImage(f.unpacked),'compare'),/mismatch/);
});
test('portable library data and private configuration are rejected',t=>{
 const f=fixture(t);fs.mkdirSync(path.join(f.image,'data'));assert.throws(()=>assertImage(f.image),/private library/);
 fs.rmdirSync(path.join(f.image,'data'));fs.writeFileSync(path.join(f.image,'app','client.ini'),'synthetic credential');assert.throws(()=>assertImage(f.image),/private library/);
});
test('linked image, linked ancestors and linked contents are rejected',t=>{
 const f=fixture(t),linked=path.join(f.root,'linked'),inside=path.join(f.image,'linked');
 fs.symlinkSync(f.image,linked,process.platform==='win32'?'junction':'dir');
 assert.throws(()=>realDirectory(linked),/real directory/);assert.throws(()=>realDirectory(path.join(linked,'app')),/real directory/);
 fs.symlinkSync(path.join(f.image,'app'),inside,process.platform==='win32'?'junction':'dir');assert.throws(()=>assertImage(f.image),/Linked/);
});
test('missing launcher and case-colliding paths fail safely',t=>{
 const f=fixture(t);fs.unlinkSync(path.join(f.image,'MeTube.exe'));assert.throws(()=>assertImage(f.image),/Incomplete/);
 if(process.platform!=='win32'){fs.writeFileSync(path.join(f.image,'Case'),'a');fs.writeFileSync(path.join(f.image,'case'),'b');assert.throws(()=>snapshot(f.image),/Case-colliding/);}
});
test('failed stages and changed ZIP never create successful output',t=>{
 const f=pendingZip(t);assert.throws(()=>completeHandoff({...f,stages:STAGES.slice(0,-1)}),/Incomplete verification stages/);assert.equal(fs.existsSync(f.output),false);
 fs.appendFileSync(f.archive,'tampered');assert.throws(()=>completeHandoff(f),/ZIP changed/);assert.equal(fs.existsSync(f.output),false);
});
test('unexpected output files or pre-existing destination are refused',t=>{
 const f=pendingZip(t);fs.writeFileSync(path.join(f.pending,'extra.txt'),'synthetic');assert.throws(()=>completeHandoff(f),/Unexpected handoff/);assert.equal(fs.existsSync(f.output),false);
 fs.unlinkSync(path.join(f.pending,'extra.txt'));fs.mkdirSync(f.output);assert.throws(()=>completeHandoff(f),/Output already exists/);assert.deepEqual(fs.readdirSync(f.output),[]);
});
test('arguments are explicit and destination cannot be confused with a child of the source',()=>{
 assert.deepEqual(parseArgs([]),{});assert.equal(parseArgs(['--icon','fixture.ico']).icon,path.resolve('fixture.ico'));
 assert.throws(()=>parseArgs(['--output']),/Usage/);assert.throws(()=>parseArgs(['--icon','a','--icon','b']),/Usage/);assert.throws(()=>parseArgs(['--publish']),/Usage/);
 assert(isInside(path.resolve('source'),path.resolve('source','target')));assert(!isInside(path.resolve('source'),path.resolve('source2')));
});
