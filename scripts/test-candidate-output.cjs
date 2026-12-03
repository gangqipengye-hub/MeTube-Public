'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {verify}=require('./verify-candidate-output.cjs');
const commit='a'.repeat(40),digest='b'.repeat(64);
const stages=['private source audit','export and extract clean source','isolated dependency cache preparation','clean source build and frontend tests','Java tests and clean packaging','archive and verify actual extracted Windows image','runtime and upstream evidence','fresh source first startup','verify exact dual ZIP checksums'];
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'metube-output-fixture-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const write=(name,content)=>fs.writeFileSync(path.join(root,name),typeof content==='string'?content:JSON.stringify(content));
 const local={schemaVersion:1,sourceCommit:commit,publicationApproved:false,localCandidateChecksPassed:true,completedStages:stages,lastStage:stages.at(-1),openGateIds:['project-license','missing-root-LICENSE']};
 const runtime={schemaVersion:1,sourceCommit:commit,publicationApproved:false,appVersion:'1.0.0',readableNotices:{publicationApproved:false},readableNoticeIndex:{sha256:digest},firstStartGuide:{sha256:digest},hlsLocal:{sha256:digest,bytes:413952}};
 const hls={schemaVersion:1,publicationApproved:false,version:'1.5.17',exactByteMatch:true,local:runtime.hlsLocal,upstream:runtime.hlsLocal};
 write('LOCAL-VERIFICATION.json',local);write('runtime-inventory.json',runtime);write('hls-provenance.json',hls);write('PRIVATE-CANDIDATE.txt','synthetic private fixture');
 const names=['MeTube-private-source-'+commit+'.zip','MeTube-private-windows-clean-'+commit+'.zip'];
 const rows=names.map(name=>{write(name,'synthetic '+name);return crypto.createHash('sha256').update('synthetic '+name).digest('hex')+'  '+name;});
 write('SHA256SUMS.txt',rows.join('\r\n')+'\r\n');
 const seal=()=>write('EVIDENCE-SHA256SUMS.txt',['LOCAL-VERIFICATION.json','PRIVATE-CANDIDATE.txt','SHA256SUMS.txt','runtime-inventory.json','hls-provenance.json'].map(name=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,name))).digest('hex')+'  '+name).join('\r\n')+'\r\n');
 seal();return {root,write,local,runtime,hls,names,rows,seal};
}
test('complete private handoff remains explicitly unapproved',t=>{const f=fixture(t);const r=verify(f.root,commit);assert.equal(r.outputConsistencyVerified,true);assert.equal(r.publicationApproved,false);assert.equal(r.completedStages,9);assert.equal(r.archives.length,2);assert.equal(r.evidenceFilesVerified,5);});
test('incomplete candidate and wrong revision cannot pass',t=>{const f=fixture(t);assert.throws(()=>verify(f.root,'c'.repeat(40)),/Unexpected output entries/);f.write('LOCAL-VERIFICATION.json',{...f.local,localCandidateChecksPassed:false});f.seal();assert.throws(()=>verify(f.root,commit),/every required stage/);f.write('LOCAL-VERIFICATION.json',{...f.local,completedStages:stages.slice(0,-1)});f.seal();assert.throws(()=>verify(f.root,commit),/every required stage/);});
test('tampered archive and duplicate checksums are refused',t=>{const f=fixture(t);f.write(f.names[0],'modified');assert.throws(()=>verify(f.root,commit),/checksum mismatch/);f.write(f.names[0],'synthetic '+f.names[0]);f.write('SHA256SUMS.txt',f.rows[0]+'\n'+f.rows[0]+'\n');f.seal();assert.throws(()=>verify(f.root,commit),/duplicate checksum/);});
test('inconsistent runtime and upstream evidence are refused',t=>{const f=fixture(t);f.write('runtime-inventory.json',{...f.runtime,sourceCommit:'c'.repeat(40)});f.seal();assert.throws(()=>verify(f.root,commit),/Runtime evidence/);f.write('runtime-inventory.json',f.runtime);f.write('hls-provenance.json',{...f.hls,upstream:{...f.hls.upstream,sha256:'c'.repeat(64)}});f.seal();assert.throws(()=>verify(f.root,commit),/HLS evidence/);});
test('extra archive is refused',t=>{const f=fixture(t);f.write('other.zip','extra');assert.throws(()=>verify(f.root,commit),/Unexpected output entries/);});

test('extra non-ZIP file and directory are refused',t=>{const f=fixture(t);f.write('private.log','synthetic log');assert.throws(()=>verify(f.root,commit),/Unexpected output entries/);fs.unlinkSync(path.join(f.root,'private.log'));fs.mkdirSync(path.join(f.root,'extra'));assert.throws(()=>verify(f.root,commit),/Unexpected output entries/);});
test('changed evidence or absent seal is refused',t=>{const f=fixture(t);f.write('PRIVATE-CANDIDATE.txt','changed');assert.throws(()=>verify(f.root,commit),/Evidence checksum mismatch/);f.seal();fs.unlinkSync(path.join(f.root,'EVIDENCE-SHA256SUMS.txt'));assert.throws(()=>verify(f.root,commit),/Unexpected output entries/);});
