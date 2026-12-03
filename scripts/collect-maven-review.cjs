'use strict';
// PRIVATE evidence collection only. No downloaded code is executed or redistributed.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const coordinates=[
 ['net.minidev','accessors-smart','2.5.2'],['org.ow2.asm','asm','9.7.1'],
 ['org.eclipse.jdt','ecj','3.33.0'],['com.zaxxer','HikariCP','6.3.0'],
 ['jakarta.servlet','jakarta.servlet-api','6.0.0'],['com.jayway.jsonpath','json-path','2.9.0'],
 ['net.minidev','json-smart','2.5.2'],['com.google.protobuf','protobuf-java','3.25.1']
];
const missingDirect=[
 ['org.mybatis','mybatis','3.5.19'],['org.mybatis','mybatis-spring','3.0.5'],
 ['com.google.protobuf','protobuf-java','3.25.1'],['com.fasterxml.jackson.datatype','jackson-datatype-jsr310','2.18.6'],
 ['org.slf4j','slf4j-api','2.0.17'],['org.slf4j','slf4j-simple','2.0.17']
];
const base='https://repo.maven.apache.org/maven2/',limit=32*1024*1024;
const hashPattern=/^[a-f0-9]{64}$/;
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
function targets(scope){
 if(!['embedded-notice','all'].includes(scope))throw Error('Unknown review scope.');
 return [...new Map((scope==='all'?[...coordinates,...missingDirect]:coordinates).map(c=>[c.join(':'),c])).values()];
}
function pomLocation(coordinate){
 const parts=typeof coordinate==='string'?coordinate.split(':'):[];
 if(parts.length!==3||!/^[-_A-Za-z0-9]+(?:\.[-_A-Za-z0-9]+)*$/.test(parts[0])||!/^[-_A-Za-z0-9][-_A-Za-z0-9.]*$/.test(parts[1])||!/^[-_A-Za-z0-9][-_A-Za-z0-9.+]*$/.test(parts[2]))throw Error('Invalid POM chain coordinate.');
 const [group,artifact,version]=parts;
 return group.replaceAll('.','/')+'/'+artifact+'/'+version+'/'+artifact+'-'+version+'.pom';
}
function pomChain(row,coordinate){
 const evidence=row.pomLicenseEvidence;
 if(!hashPattern.test(row.pomSha256||'')||evidence?.publicationApproved!==false||!['direct','inherited','no-declaration','missing-pom','cycle','depth-limit','unresolved-coordinate','unresolved-license'].includes(evidence.status)||!Array.isArray(evidence.licenses)||!Array.isArray(evidence.chain)||evidence.chain.length<1||evidence.chain.length>32)throw Error('Incomplete local POM evidence: '+coordinate);
 const seen=new Set();
 const chain=evidence.chain.map(entry=>{
  if(entry?.path!==pomLocation(entry?.coordinate)||!hashPattern.test(entry.sha256||'')||seen.has(entry.coordinate))throw Error('Invalid or duplicate POM chain entry.');
  seen.add(entry.coordinate);return {coordinate:entry.coordinate,path:entry.path,sha256:entry.sha256};
 });
 if(chain[0].coordinate!==coordinate||chain[0].sha256!==row.pomSha256||(evidence.status==='direct'&&chain.length!==1)||(evidence.status==='inherited'&&chain.length<2))throw Error('Inconsistent local POM chain: '+coordinate);
 return {status:evidence.status,chain};
}
function validateRuntime(runtime,scope){
 if(runtime?.schemaVersion!==1||runtime.publicationApproved!==false||!/^[a-f0-9]{40}$/.test(runtime.sourceCommit)||!Array.isArray(runtime.resolvedMavenArtifacts)||!Array.isArray(runtime.stagedJars))throw Error('Expected private runtime inventory with exact commit.');
 const selected=targets(scope);
 if(scope==='all'){
  const finding=runtime.noticeReview;
  if(!Array.isArray(finding?.stagedJarsWithoutEmbeddedNotices)||!Array.isArray(finding?.resolvedJarsWithoutDirectPomLicense)||[...finding.stagedJarsWithoutEmbeddedNotices,...finding.resolvedJarsWithoutDirectPomLicense].some(v=>typeof v!=='string'))throw Error('Missing runtime notice review findings.');
  const noticeNames=new Set(coordinates.map(([,a,v])=>'app/lib/'+a+'-'+v+'.jar'));
  const pomNames=new Set(missingDirect.map(([,a,v])=>a+'-'+v+'.jar'));
  const shipped=new Set(runtime.resolvedMavenArtifacts.filter(r=>r.shipped===true).map(r=>r.expectedFile));
  if(finding.stagedJarsWithoutEmbeddedNotices.some(name=>!noticeNames.has(name))||finding.resolvedJarsWithoutDirectPomLicense.some(name=>shipped.has(name)&&!pomNames.has(name)))throw Error('New shipped notice/POM findings require an updated review target list.');
 }
 return selected.map(([group,artifact,version])=>{
  const name=artifact+'-'+version+'.jar',coordinate=[group,artifact,version].join(':');
  const rows=runtime.resolvedMavenArtifacts.filter(r=>r.group===group&&r.artifact===artifact&&r.version===version&&r.type==='jar'&&r.shipped===true&&r.expectedFile===name);
  const staged=runtime.stagedJars.filter(r=>r.path==='app/lib/'+name);
  if(rows.length!==1||staged.length!==1||!hashPattern.test(rows[0].resolvedSha256||'')||rows[0].resolvedSha256!==staged[0].sha256)throw Error('Missing or inconsistent shipped artifact: '+name);
  const item={group,artifact,version,name,coordinate,sha256:rows[0].resolvedSha256};
  if(scope==='all')item.pomEvidence=pomChain(rows[0],coordinate);
  return item;
 });
}
function materials(item){
 const stem=item.artifact+'-'+item.version,url=base+item.group.replaceAll('.','/')+'/'+item.artifact+'/'+item.version+'/';
 return [{name:stem+'.pom',url:url+stem+'.pom',expected:item.pomEvidence?.chain[0].sha256},{name:stem+'-sources.jar',url:url+stem+'-sources.jar'},...(item.pomEvidence?.chain.slice(1).map((entry,i)=>({name:stem+'-parent-'+String(i+1).padStart(2,'0')+'.pom',url:base+entry.path,expected:entry.sha256}))||[])];
}
async function download(url,request){
 const response=await request(url,{redirect:'error',signal:AbortSignal.timeout(60000)});
 if(!response.ok){await response.body?.cancel();throw Error('HTTP '+response.status);}
 if(!response.body)throw Error('Missing response body.');
 const length=response.headers.get('content-length');
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>limit)){await response.body.cancel();throw Error('Oversized upstream artifact.');}
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit)throw Error('Oversized upstream artifact.');chunks.push(Buffer.from(value));}}
 finally{await reader.cancel();reader.releaseLock();}
 if(!size)throw Error('Empty upstream artifact.');
 return Buffer.concat(chunks,size);
}
function realDirectory(dir){
 for(let p=dir;;p=path.dirname(p)){
  const st=fs.lstatSync(p);if(!st.isDirectory()||st.isSymbolicLink())throw Error('Expected real output directory ancestors.');if(path.dirname(p)===p)break;
 }
}
async function collect(runtime,output,request=fetch,scope='embedded-notice'){
 const inputs=validateRuntime(runtime,scope),dir=path.resolve(output);
 realDirectory(path.dirname(dir));fs.mkdirSync(dir); // exclusive new directory; never overwrite a review
 const rows=[];
 for(const item of inputs){
  const url=base+item.group.replaceAll('.','/')+'/'+item.artifact+'/'+item.version+'/';
  const row={coordinate:item.coordinate,localBinarySha256:item.sha256,binaryUrl:url+item.name,binaryMatch:false,sourceReviewComplete:false};
  if(item.pomEvidence)row.pomEvidence=item.pomEvidence;
  try{
   const binary=await download(row.binaryUrl,request);
   row.upstreamBinarySha256=digest(binary);row.binaryBytes=binary.length;
   if(row.upstreamBinarySha256!==item.sha256)throw Error('Upstream binary differs from staged binary.');
   row.binaryMatch=true;row.materials=[];
   for(const {name,url,expected} of materials(item)){
    const bytes=await download(url,request),sha256=digest(bytes);
    if(expected&&sha256!==expected)throw Error('Upstream POM differs from local POM evidence.');
    fs.writeFileSync(path.join(dir,name),bytes,{flag:'wx'});
    row.materials.push({name,url,bytes:bytes.length,sha256});
   }
  }catch(error){row.error=String(error.message).slice(0,400);}
  rows.push(row);
 }
 const report={schemaVersion:1,publicationApproved:false,sourceCommit:runtime.sourceCommit,registry:base,scope,allBinaryMatches:rows.every(r=>r.binaryMatch),allReviewMaterialsRetrieved:rows.every((r,i)=>r.binaryMatch&&r.materials?.length===materials(inputs[i]).length&&!r.error),rows,notes:'POM/source JAR are review inputs only. Actual license, NOTICE, corresponding source and redistribution approval remain manual.'};
 fs.writeFileSync(path.join(dir,'maven-review.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 return report;
}
function verifyAll(runtime,output){
 const inputs=validateRuntime(runtime,'all'),dir=path.resolve(output);realDirectory(dir);
 function read(name,max){const file=path.join(dir,name),st=fs.lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||st.size<1||st.size>max)throw Error('Invalid review file: '+name);return fs.readFileSync(file);}
 const report=JSON.parse(read('maven-review.json',1024*1024));
 if(report?.schemaVersion!==1||report.sourceCommit!==runtime.sourceCommit||report.publicationApproved!==false||report.registry!==base||report.scope!=='all'||report.allBinaryMatches!==true||report.allReviewMaterialsRetrieved!==true||!Array.isArray(report.rows)||report.rows.length!==inputs.length)throw Error('Incomplete or inconsistent review report.');
 const names=new Set(['maven-review.json']);
 for(const item of inputs){
  const matches=report.rows.filter(row=>row.coordinate===item.coordinate),row=matches[0],expected=materials(item);
  const url=base+item.group.replaceAll('.','/')+'/'+item.artifact+'/'+item.version+'/'+item.name;
  if(matches.length!==1||row.sourceReviewComplete!==false||row.error||row.binaryMatch!==true||row.binaryUrl!==url||row.localBinarySha256!==item.sha256||row.upstreamBinarySha256!==item.sha256||!Number.isSafeInteger(row.binaryBytes)||row.binaryBytes<1||row.binaryBytes>limit||JSON.stringify(row.pomEvidence)!==JSON.stringify(item.pomEvidence)||!Array.isArray(row.materials)||row.materials.length!==expected.length)throw Error('Inconsistent review row: '+item.coordinate);
  for(const entry of expected){
   const found=row.materials.filter(m=>m.name===entry.name),m=found[0];
   if(found.length!==1||names.has(entry.name)||m.url!==entry.url||!hashPattern.test(m.sha256||'')||(entry.expected&&m.sha256!==entry.expected))throw Error('Invalid review material: '+entry.name);
   const bytes=read(entry.name,limit);if(bytes.length!==m.bytes||digest(bytes)!==m.sha256)throw Error('Review material checksum mismatch: '+entry.name);
   names.add(entry.name);
  }
 }
 if(JSON.stringify(fs.readdirSync(dir).sort())!==JSON.stringify([...names].sort()))throw Error('Unexpected review directory entries.');
 return {sourceCommit:runtime.sourceCommit,verifiedTargets:inputs.length,verifiedFiles:names.size-1,publicationApproved:false};
}
if(require.main===module){
 (async()=>{
  const args=process.argv.slice(2),mode=args[0]?.startsWith('--')?args.shift():null;
  const [input,output,...extra]=args;
  if(!input||!output||extra.length||![null,'--all','--verify-all'].includes(mode))throw Error('Usage: node scripts/collect-maven-review.cjs [--all|--verify-all] <runtime-inventory.json> <private-review-directory>');
  const runtime=JSON.parse(fs.readFileSync(input,'utf8').replace(/^\uFEFF/,''));
  if(mode==='--verify-all'){console.log(JSON.stringify(verifyAll(runtime,output)));return;}
  const report=await collect(runtime,output,fetch,mode==='--all'?'all':'embedded-notice');
  console.log(JSON.stringify({sourceCommit:report.sourceCommit,scope:report.scope,targets:report.rows.length,allBinaryMatches:report.allBinaryMatches,allReviewMaterialsRetrieved:report.allReviewMaterialsRetrieved,publicationApproved:false}));
  if(!report.allReviewMaterialsRetrieved)process.exitCode=1;
 })().catch(error=>{console.error(error.message);process.exitCode=1;});
}
module.exports={collect,verifyAll};
