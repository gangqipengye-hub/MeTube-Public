const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {verifyPrivateFullOutput,STAGES}=require('./verify-private-full-output.cjs');
const sha='a'.repeat(40);
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'metube-output-fixture-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const name='MeTube-private-full-'+sha.slice(0,12)+'.zip',zip=path.join(dir,name),bytes=Buffer.from('synthetic archive bytes, not executable');
 fs.writeFileSync(zip,bytes);const digest=crypto.createHash('sha256').update(bytes).digest('hex');
 const report={schemaVersion:1,sourceCommit:sha,packageMode:'full-private-experience',publicationApproved:false,localChecksPassed:true,completedStages:[...STAGES],webappFiles:3,iconSourceSha256:null,archive:{name,bytes:bytes.length,sha256:digest},cloudCiVerified:false,physicalHardwareVerified:false,noviceUsabilityVerified:false};
 const save=()=>fs.writeFileSync(path.join(dir,'LOCAL-VERIFICATION.json'),JSON.stringify(report));save();
 fs.writeFileSync(path.join(dir,'SHA256SUMS.txt'),digest+'  '+name+'\n');
 fs.writeFileSync(path.join(dir,'PRIVATE-FULL-PREVIEW.txt'),'PRIVATE FULL EXPERIENCE ONLY. For authorized local testing; no public redistribution approval.\nSource commit: '+sha+'\nUnzip the entire MeTube folder; keep app and runtime beside MeTube.exe.\n');
 return {dir,zip,report,save};
}
test('exact handoff and independently supplied commit verify',t=>{const f=fixture(t);assert.deepEqual(verifyPrivateFullOutput(f.dir,sha),f.report);});
test('same-length archive tampering and truncated archive fail',t=>{const f=fixture(t);const b=fs.readFileSync(f.zip);b[0]^=1;fs.writeFileSync(f.zip,b);assert.throws(()=>verifyPrivateFullOutput(f.dir,sha),/SHA-256/);fs.truncateSync(f.zip,b.length-1);assert.throws(()=>verifyPrivateFullOutput(f.dir,sha),/size mismatch/);});
test('wrong SHA, incomplete stages, or fabricated approval fail',t=>{const f=fixture(t);assert.throws(()=>verifyPrivateFullOutput(f.dir,'b'.repeat(40)),/entries/);assert.throws(()=>verifyPrivateFullOutput(f.dir,'a'),/full source/);f.report.completedStages.pop();f.save();assert.throws(()=>verifyPrivateFullOutput(f.dir,sha),/incomplete/);f.report.completedStages=[...STAGES];f.report.publicationApproved=true;f.save();assert.throws(()=>verifyPrivateFullOutput(f.dir,sha),/incomplete/);});
test('checksum or private notice mismatch and unexpected entries fail',t=>{const f=fixture(t);const sum=path.join(f.dir,'SHA256SUMS.txt'),original=fs.readFileSync(sum);fs.appendFileSync(sum,'extra\n');assert.throws(()=>verifyPrivateFullOutput(f.dir,sha),/checksum manifest/);fs.writeFileSync(sum,original);fs.appendFileSync(path.join(f.dir,'PRIVATE-FULL-PREVIEW.txt'),'public');assert.throws(()=>verifyPrivateFullOutput(f.dir,sha),/notice mismatch/);fs.writeFileSync(path.join(f.dir,'extra.txt'),'x');assert.throws(()=>verifyPrivateFullOutput(f.dir,sha),/entries/);});
test('linked evidence and linked output directory fail',t=>{const f=fixture(t),link=path.join(f.dir,'link');fs.symlinkSync(f.dir,link,process.platform==='win32'?'junction':'dir');assert.throws(()=>verifyPrivateFullOutput(link,sha),/real output/);fs.unlinkSync(link);const evidence=path.join(f.dir,'SHA256SUMS.txt');fs.unlinkSync(evidence);fs.mkdirSync(evidence);assert.throws(()=>verifyPrivateFullOutput(f.dir,sha),/regular handoff file/);});
