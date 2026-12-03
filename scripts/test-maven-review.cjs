'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {collect,verifyAll}=require('./collect-maven-review.cjs');
const coords=[['net.minidev','accessors-smart','2.5.2'],['org.ow2.asm','asm','9.7.1'],['org.eclipse.jdt','ecj','3.33.0'],['com.zaxxer','HikariCP','6.3.0'],['jakarta.servlet','jakarta.servlet-api','6.0.0'],['com.jayway.jsonpath','json-path','2.9.0'],['net.minidev','json-smart','2.5.2'],['com.google.protobuf','protobuf-java','3.25.1']];
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'metube-maven-review-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const sha256=crypto.createHash('sha256').update('binary fixture').digest('hex');
 const resolvedMavenArtifacts=coords.map(([group,artifact,version])=>({group,artifact,version,type:'jar',shipped:true,expectedFile:artifact+'-'+version+'.jar',resolvedSha256:sha256}));
 const runtime={schemaVersion:1,sourceCommit:'a'.repeat(40),publicationApproved:false,resolvedMavenArtifacts,stagedJars:resolvedMavenArtifacts.map(r=>({path:'app/lib/'+r.expectedFile,sha256}))};
 const out=path.join(root,'review'),calls=[];
 const request=async(url,opts)=>{calls.push(url);assert(url.startsWith('https://repo.maven.apache.org/maven2/'));assert.equal(opts.redirect,'error');return new Response(url.endsWith('-sources.jar')?'source fixture':url.endsWith('.pom')?'pom fixture':'binary fixture');};
 return {root,out,runtime,calls,request};
}
test('eight exact artifacts matched and review materials retained without approval',async t=>{const f=fixture(t),r=await collect(f.runtime,f.out,f.request);assert.equal(r.allBinaryMatches,true);assert.equal(r.allReviewMaterialsRetrieved,true);assert.equal(r.publicationApproved,false);assert.equal(f.calls.length,24);assert.equal(fs.readdirSync(f.out).length,17);assert(r.rows.every(row=>!row.sourceReviewComplete));assert.equal(JSON.parse(fs.readFileSync(path.join(f.out,'maven-review.json'))).sourceCommit,f.runtime.sourceCommit);});
test('wrong staged identity refuses before any download or output',async t=>{const f=fixture(t);f.runtime.stagedJars[0].sha256='b'.repeat(64);await assert.rejects(collect(f.runtime,f.out,f.request),/inconsistent shipped/);assert.equal(f.calls.length,0);assert(!fs.existsSync(f.out));});
test('binary mismatch never retrieves corresponding materials for that row',async t=>{const f=fixture(t);const r=await collect(f.runtime,f.out,async(url,opts)=>url.includes('/accessors-smart/')?new Response('different binary'):f.request(url,opts));assert.equal(r.allBinaryMatches,false);assert.equal(r.allReviewMaterialsRetrieved,false);assert.equal(r.rows[0].binaryMatch,false);assert.equal(r.rows[0].materials,undefined);assert.equal(r.rows[1].binaryMatch,true);});
test('missing source and oversized downloads remain explicit failures',async t=>{const f=fixture(t);const r=await collect(f.runtime,f.out,async(url,opts)=>url.includes('/asm/')&&url.endsWith('-sources.jar')?new Response(null,{status:404}):url.includes('/ecj/')?new Response('fixture',{headers:{'content-length':'33554433'}}):f.request(url,opts));assert.equal(r.allReviewMaterialsRetrieved,false);assert.equal(r.rows[1].error,'HTTP 404');assert.equal(r.rows[2].error,'Oversized upstream artifact.');});
test('existing review directory is never overwritten',async t=>{const f=fixture(t);fs.mkdirSync(f.out);fs.writeFileSync(path.join(f.out,'keep'),'original');await assert.rejects(collect(f.runtime,f.out,f.request),/EEXIST/);assert.equal(fs.readFileSync(path.join(f.out,'keep'),'utf8'),'original');assert.equal(f.calls.length,0);});

const directMissing=[['org.mybatis','mybatis','3.5.19'],['org.mybatis','mybatis-spring','3.0.5'],['com.google.protobuf','protobuf-java','3.25.1'],['com.fasterxml.jackson.datatype','jackson-datatype-jsr310','2.18.6'],['org.slf4j','slf4j-api','2.0.17'],['org.slf4j','slf4j-simple','2.0.17']];
const hash=text=>crypto.createHash('sha256').update(text).digest('hex');
function fullFixture(t){
 const f=fixture(t),rows=f.runtime.resolvedMavenArtifacts;
 const seen=new Set(rows.map(r=>[r.group,r.artifact,r.version].join(':')));
 for(const [group,artifact,version] of directMissing){
  if(seen.has([group,artifact,version].join(':')))continue;
  const expectedFile=artifact+'-'+version+'.jar',resolvedSha256=hash('binary fixture');
  rows.push({group,artifact,version,type:'jar',shipped:true,expectedFile,resolvedSha256});
  f.runtime.stagedJars.push({path:'app/lib/'+expectedFile,sha256:resolvedSha256});
 }
 const missing=new Set(directMissing.map(c=>c.join(':')));
 for(const r of rows){
  const coordinate=[r.group,r.artifact,r.version].join(':'),inherited=missing.has(coordinate);
  r.pomSha256=hash('pom fixture');
  const chain=[{coordinate,path:r.group.replaceAll('.','/')+'/'+r.artifact+'/'+r.version+'/'+r.artifact+'-'+r.version+'.pom',sha256:r.pomSha256}];
  if(inherited)chain.push({coordinate:'org.fixture:parent:1',path:'org/fixture/parent/1/parent-1.pom',sha256:hash('parent fixture')});
  r.pomLicenseEvidence={status:inherited?'inherited':'direct',licenses:[{name:'Synthetic fixture',url:''}],chain,publicationApproved:false};
 }
 f.runtime.noticeReview={stagedJarsWithoutEmbeddedNotices:coords.map(([,a,v])=>'app/lib/'+a+'-'+v+'.jar'),resolvedJarsWithoutDirectPomLicense:directMissing.map(([,a,v])=>a+'-'+v+'.jar')};
 const baseRequest=f.request;f.request=async(url,opts)=>{if(url.endsWith('/parent-1.pom')){f.calls.push(url);assert.equal(opts.redirect,'error');return new Response('parent fixture');}return baseRequest(url,opts);};
 return f;
}
test('union covers all thirteen unique artifacts and exact parent POM bytes',async t=>{
 const f=fullFixture(t),r=await collect(f.runtime,f.out,f.request,'all');assert.equal(r.rows.length,13);assert.equal(r.rows.filter(x=>x.coordinate.includes(':protobuf-java:')).length,1);assert.equal(r.rows.filter(x=>x.pomEvidence.status==='inherited').length,6);assert.equal(r.allReviewMaterialsRetrieved,true);assert.equal(r.publicationApproved,false);assert.equal(f.calls.length,45);
 assert.deepEqual(verifyAll(f.runtime,f.out),{sourceCommit:f.runtime.sourceCommit,verifiedTargets:13,verifiedFiles:32,publicationApproved:false});
});
test('unrecognized new shipped findings, traversal and inconsistent POM identity refuse before network',async t=>{
 const f=fullFixture(t),findings=f.runtime.noticeReview.stagedJarsWithoutEmbeddedNotices;
 findings.push('app/lib/unreviewed.jar');await assert.rejects(collect(f.runtime,f.out,f.request,'all'),/New shipped/);findings.pop();
 const parent=f.runtime.resolvedMavenArtifacts.find(r=>r.pomLicenseEvidence.chain.length>1).pomLicenseEvidence.chain[1];const original=parent.path;
 parent.path='../../private.pom';await assert.rejects(collect(f.runtime,f.out,f.request,'all'),/POM chain entry/);parent.path=original;
 f.runtime.resolvedMavenArtifacts[0].pomSha256='f'.repeat(64);await assert.rejects(collect(f.runtime,f.out,f.request,'all'),/Inconsistent local POM chain/);assert.equal(f.calls.length,0);assert(!fs.existsSync(f.out));
});
test('upstream child or parent POM mismatch never becomes completed evidence',async t=>{
 const f=fullFixture(t),r=await collect(f.runtime,f.out,async(url,opts)=>url.endsWith('/parent-1.pom')||url.endsWith('/asm-9.7.1.pom')?new Response('different POM'):f.request(url,opts),'all');
 assert.equal(r.allBinaryMatches,true);assert.equal(r.allReviewMaterialsRetrieved,false);assert.equal(r.rows.filter(x=>x.error==='Upstream POM differs from local POM evidence.').length,7);assert.throws(()=>verifyAll(f.runtime,f.out),/Incomplete or inconsistent/);
});
test('offline verification rejects modified materials, extra files, and asserted legal approval',async t=>{
 const f=fullFixture(t);await collect(f.runtime,f.out,f.request,'all');
 const file=path.join(f.out,'protobuf-java-3.25.1-parent-01.pom'),bytes=fs.readFileSync(file);fs.writeFileSync(file,'altered');assert.throws(()=>verifyAll(f.runtime,f.out),/checksum mismatch/);fs.writeFileSync(file,bytes);
 const extra=path.join(f.out,'extra.txt');fs.writeFileSync(extra,'fixture');assert.throws(()=>verifyAll(f.runtime,f.out),/Unexpected review directory/);fs.unlinkSync(extra);
 const reportPath=path.join(f.out,'maven-review.json'),r=JSON.parse(fs.readFileSync(reportPath,'utf8'));r.rows[0].sourceReviewComplete=true;fs.writeFileSync(reportPath,JSON.stringify(r));assert.throws(()=>verifyAll(f.runtime,f.out),/Inconsistent review row/);
});
