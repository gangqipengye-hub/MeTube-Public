'use strict';
// Private maintainer handoff consistency check. Does not build, extract, publish or attest origin.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const stages=['private source audit','export and extract clean source','isolated dependency cache preparation','clean source build and frontend tests','Java tests and clean packaging','archive and verify actual extracted Windows image','runtime and upstream evidence','fresh source first startup','verify exact dual ZIP checksums'];
const sha256=/^[a-f0-9]{64}$/i;
const evidence=['LOCAL-VERIFICATION.json','PRIVATE-CANDIDATE.txt','SHA256SUMS.txt','runtime-inventory.json','hls-provenance.json'];
const sealName='EVIDENCE-SHA256SUMS.txt';
function verify(directory,commit){
 if(typeof commit!=='string'||!/^[a-f0-9]{40}$/.test(commit))throw Error('Supply the exact 40-character candidate commit.');
 const root=path.resolve(directory);
 for(let p=root;;p=path.dirname(p)){
  const st=fs.lstatSync(p);
  if(!st.isDirectory()||st.isSymbolicLink())throw Error('Expected a real output directory and ancestors.');
  if(path.dirname(p)===p)break;
 }
 function file(name){
  const p=path.join(root,name),st=fs.lstatSync(p);
  if(!st.isFile()||st.isSymbolicLink()||st.size===0)throw Error('Invalid output file: '+name);
  return p;
 }
 function json(name){return JSON.parse(fs.readFileSync(file(name),'utf8').replace(/^\uFEFF/,''));}
 function hash(name){
  const fd=fs.openSync(file(name),'r'),h=crypto.createHash('sha256'),buf=Buffer.alloc(1024*1024);
  try{let n;while((n=fs.readSync(fd,buf,0,buf.length,null))>0)h.update(buf.subarray(0,n));return h.digest('hex');}finally{fs.closeSync(fd);}
 }
 const names=['MeTube-private-source-'+commit+'.zip','MeTube-private-windows-clean-'+commit+'.zip'];
 const actual=fs.readdirSync(root).sort(),expected=[...names,...evidence,sealName].sort();
 if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error('Unexpected output entries: expected exactly two ZIPs and six evidence files.');
 const seal=fs.readFileSync(file(sealName),'ascii').trimEnd().split(/\r?\n/),sealed=new Set();
 if(seal.length!==evidence.length)throw Error('Invalid evidence checksum count.');
 for(const row of seal){
  const match=/^([a-f0-9]{64})  ([A-Za-z0-9.-]+)$/.exec(row);
  if(!match||!evidence.includes(match[2])||sealed.has(match[2]))throw Error('Invalid or duplicate evidence checksum row.');
  sealed.add(match[2]);
  if(hash(match[2])!==match[1])throw Error('Evidence checksum mismatch: '+match[2]);
 }
 const local=json('LOCAL-VERIFICATION.json');
 if(local.schemaVersion!==1||local.sourceCommit!==commit||local.publicationApproved!==false||local.localCandidateChecksPassed!==true||JSON.stringify(local.completedStages)!==JSON.stringify(stages)||local.lastStage!==stages.at(-1))throw Error('Local candidate did not complete every required stage for this commit.');
 if(!Array.isArray(local.openGateIds)||local.openGateIds.some(id=>typeof id!=='string'||(id!=='missing-root-LICENSE'&&!/^[a-z][a-z0-9-]*$/.test(id)))||new Set(local.openGateIds).size!==local.openGateIds.length)throw Error('Invalid local gate evidence.');
 const runtime=json('runtime-inventory.json'),hls=json('hls-provenance.json');
 if(runtime.schemaVersion!==1||runtime.sourceCommit!==commit||runtime.publicationApproved!==false||!/^\d+\.\d+\.\d+$/.test(runtime.appVersion)||runtime.readableNotices?.publicationApproved!==false||!sha256.test(runtime.readableNoticeIndex?.sha256)||!sha256.test(runtime.firstStartGuide?.sha256))throw Error('Runtime evidence is missing or inconsistent.');
 if(hls.schemaVersion!==1||hls.publicationApproved!==false||hls.version!=='1.5.17'||hls.exactByteMatch!==true||!sha256.test(hls.local?.sha256)||hls.local.sha256!==hls.upstream?.sha256||hls.local.sha256!==runtime.hlsLocal?.sha256||!Number.isSafeInteger(hls.local.bytes)||hls.local.bytes<=0||hls.local.bytes!==hls.upstream?.bytes||hls.local.bytes!==runtime.hlsLocal?.bytes)throw Error('HLS evidence is missing or inconsistent.');
 const rows=fs.readFileSync(file('SHA256SUMS.txt'),'ascii').trimEnd().split(/\r?\n/),seen=new Set(),archives=[];
 if(rows.length!==2)throw Error('Expected exactly two checksum rows.');
 for(const row of rows){
  const match=/^([a-f0-9]{64})  ([A-Za-z0-9.-]+\.zip)$/.exec(row);
  if(!match||!names.includes(match[2])||seen.has(match[2]))throw Error('Invalid or duplicate checksum row.');
  const [,digest,name]=match;seen.add(name);
  if(hash(name)!==digest)throw Error('ZIP checksum mismatch: '+name);
  archives.push({name,sha256:digest});
 }
 file('PRIVATE-CANDIDATE.txt');
 return {sourceCommit:commit,outputConsistencyVerified:true,publicationApproved:false,completedStages:stages.length,evidenceFilesVerified:sealed.size,openGateIds:local.openGateIds,archives};
}
if(require.main===module){
 try{const [dir,commit,...extra]=process.argv.slice(2);if(!dir||!commit||extra.length)throw Error('Usage: node scripts/verify-candidate-output.cjs <output-directory> <exact-commit>');console.log(JSON.stringify(verify(dir,commit),null,2));}
 catch(error){console.error(error.message);process.exitCode=1;}
}
module.exports={verify};
