// Verify a received private full-experience handoff without launching its executable.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const STAGES=Object.freeze(['source and asset audit','frontend build and tests','Java tests and full package','full image and archive','extracted desktop startup and backup/restore','extracted native browser playback','extracted existing-library upgrade','unchanged image and source']);
const fail=message=>{throw Error(message);};
function verifyPrivateFullOutput(directory,expectedSha){
 if(!/^[a-f0-9]{40}$/.test(expectedSha||''))fail('Expected an independently known full source commit SHA.');
 const root=path.resolve(directory);
 for(let current=root;;current=path.dirname(current)){
  const st=fs.lstatSync(current);
  if(st.isSymbolicLink()||!st.isDirectory())fail('Expected a real output directory and ancestors.');
  if(path.dirname(current)===current)break;
 }
 const archiveName='MeTube-private-full-'+expectedSha.slice(0,12)+'.zip';
 const names=['LOCAL-VERIFICATION.json','PRIVATE-FULL-PREVIEW.txt','SHA256SUMS.txt',archiveName].sort();
 if(JSON.stringify(fs.readdirSync(root).sort())!==JSON.stringify(names))fail('Unexpected private handoff entries.');
 function file(name){
  const location=path.join(root,name),st=fs.lstatSync(location);
  if(!st.isFile()||st.isSymbolicLink()||!st.size)fail('Expected a nonempty regular handoff file: '+name);
  return {location,size:st.size};
 }
 function read(name,max){
  const f=file(name);if(f.size>max)fail('Oversized handoff evidence: '+name);
  return fs.readFileSync(f.location,'utf8');
 }
 const report=JSON.parse(read('LOCAL-VERIFICATION.json',65536));
 if(!report||report.schemaVersion!==1||report.sourceCommit!==expectedSha||report.packageMode!=='full-private-experience'||report.publicationApproved!==false||report.localChecksPassed!==true||report.cloudCiVerified!==false||report.physicalHardwareVerified!==false||report.noviceUsabilityVerified!==false||JSON.stringify(report.completedStages)!==JSON.stringify(STAGES)||!Number.isSafeInteger(report.webappFiles)||report.webappFiles<1||(report.iconSourceSha256!==null&&!/^[a-f0-9]{64}$/.test(report.iconSourceSha256||'')))fail('Invalid or incomplete private verification report.');
 const entry=report.archive,zip=file(archiveName);
 if(!entry||entry.name!==archiveName||!Number.isSafeInteger(entry.bytes)||entry.bytes!==zip.size||!/^[a-f0-9]{64}$/.test(entry.sha256||''))fail('Archive report identity or size mismatch.');
 if(read('SHA256SUMS.txt',1024)!==entry.sha256+'  '+archiveName+'\n')fail('Archive checksum manifest mismatch.');
 if(read('PRIVATE-FULL-PREVIEW.txt',2048)!=='PRIVATE FULL EXPERIENCE ONLY. For authorized local testing; no public redistribution approval.\nSource commit: '+expectedSha+'\nUnzip the entire MeTube folder; keep app and runtime beside MeTube.exe.\n')fail('Private-use handoff notice mismatch.');
 const fd=fs.openSync(zip.location,'r'),hash=crypto.createHash('sha256'),buf=Buffer.allocUnsafe(1024*1024);let bytes=0;
 try{for(let n;(n=fs.readSync(fd,buf,0,buf.length,null))>0;){hash.update(buf.subarray(0,n));bytes+=n;}}finally{fs.closeSync(fd);}
 if(bytes!==entry.bytes||hash.digest('hex')!==entry.sha256)fail('Archive SHA-256 or length mismatch.');
 return report;
}
if(require.main===module){try{
 if(process.argv.length!==4)fail('Usage: node scripts/verify-private-full-output.cjs <output directory> <full source SHA>');
 const report=verifyPrivateFullOutput(process.argv[2],process.argv[3]);
 console.log('Private handoff integrity verified: '+report.archive.name+'\nSHA-256: '+report.archive.sha256+'\nNot a signature, native retest or publication approval.');
}catch(error){console.error(error.message);process.exitCode=1;}}
module.exports={verifyPrivateFullOutput,STAGES};
