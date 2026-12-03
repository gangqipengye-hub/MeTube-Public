// Read-only audit of reachable Git objects. Never print matched values or author identities.
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const MAX=2*1024*1024;
function git(root,args,input,encoding='utf8'){
 const p=cp.spawnSync('git',['-C',root,...args],{input,encoding,maxBuffer:128*1024*1024,windowsHide:true});
 if(p.error||p.status!==0)throw new Error('Git audit command failed: '+args[0]);
 return p.stdout;
}
function classify(text,owner=''){
 const rules=[
 ['personal-home-path',/(?<![A-Za-z0-9_:/])(?:[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s"'<>]+|\/(?:home|Users)\/[^/\s"'<>]+)/i],
 ['email-candidate',/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i],
 ['credential-literal-candidate',/\b(?:password|passwd|api[_-]?key|client[_-]?secret)\s*[:=]\s*['"][^'"\r\n]{3,}['"]/i],
 ['token-format-candidate',/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[A-Z0-9]{16})\b/],
 ['private-key-marker',/-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/]
 ];
 const result=new Set();
 for(const [kind,re] of rules)if(re.test(text))result.add(kind);
 if(owner&&text.toLowerCase().includes('github.com/'+owner.toLowerCase()+'/'))result.add('developer-repo-reference');
 return [...result].sort();
}
function ownerOf(root){
 try{return /github\.com[:/]([A-Za-z0-9-]+)\//i.exec(git(root,['config','--get','remote.origin.url']).trim())?.[1]||'';}catch{return '';}
}
function decode(bytes){
 try{
  if(bytes[0]===255&&bytes[1]===254)return new TextDecoder('utf-16le',{fatal:true}).decode(bytes);
  if(bytes[0]===254&&bytes[1]===255)return new TextDecoder('utf-16be',{fatal:true}).decode(bytes);
  if(bytes.includes(0))return null;
  return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 }catch{return null;}
}
function audit(root){
 if(git(root,['rev-parse','--is-shallow-repository']).trim()!=='false')throw new Error('Full reachable history required; fetch-depth: 0');
 const head=git(root,['rev-parse','HEAD']).trim(),owner=ownerOf(root);
 const refs=git(root,['for-each-ref','--format=%(refname)']).trim().split('\n').filter(Boolean).length;
 const unique=[...new Set(git(root,['rev-list','--objects','--no-object-names','--all','HEAD']).trim().split(/\s+/).filter(Boolean))];
 const rows=git(root,['cat-file','--batch-check=%(objectname) %(objecttype) %(objectsize)'],unique.join('\n')+'\n').trim().split('\n').filter(Boolean).map(s=>s.trim().split(' '));
 if(rows.length!==unique.length||rows.some(a=>a.length!==3||!Number.isSafeInteger(Number(a[2]))))throw new Error('Object inventory incomplete');
 const headPaths=new Map();
 for(const entry of git(root,['ls-tree','-r','-z','HEAD']).split('\0').filter(Boolean)){
  const tab=entry.indexOf('\t'),meta=entry.slice(0,tab).split(' '),name=entry.slice(tab+1);
  if(meta[1]==='blob')headPaths.set(meta[2],[...(headPaths.get(meta[2])||[]),name]);
 }
 const candidates=rows.filter(a=>a[1]==='blob'||a[1]==='commit'),eligible=candidates.filter(a=>Number(a[2])<=MAX);
 const totals={reachableObjects:unique.length,refs,commitObjects:candidates.filter(a=>a[1]==='commit').length,blobObjects:candidates.filter(a=>a[1]==='blob').length,oversize:candidates.length-eligible.length,decodedText:0,binaryOrInvalidEncoding:0,headCandidateFiles:0,historyCandidateObjects:0,commitMetadataWithEmail:0};
 const byCategory={},headFindings=[],historyFindings=[];
 for(let start=0;start<eligible.length;start+=24){
  const batch=eligible.slice(start,start+24),data=git(root,['cat-file','--batch'],batch.map(a=>a[0]).join('\n')+'\n',null);
  let pos=0;
  for(const [id,type,sizeText] of batch){
   const end=data.indexOf(10,pos);
   if(end<0)throw new Error('Truncated batch header');
   const fields=data.subarray(pos,end).toString('ascii').split(' '),size=Number(sizeText);
   if(fields[0]!==id||fields[1]!==type||Number(fields[2])!==size||data[end+1+size]!==10)throw new Error('Invalid Git batch response');
   const content=decode(data.subarray(end+1,end+1+size));pos=end+2+size;
   if(content===null){totals.binaryOrInvalidEncoding++;continue;}
   totals.decodedText++;
   if(type==='commit'&&/^(?:author|committer) .+<[^>]+>/m.test(content))totals.commitMetadataWithEmail++;
   const kinds=classify(content,owner);
   if(!kinds.length)continue;
   totals.historyCandidateObjects++;
   for(const k of kinds)byCategory[k]=(byCategory[k]||0)+1;
   historyFindings.push({object:id,type,categories:kinds});
   for(const name of headPaths.get(id)||[]){
    totals.headCandidateFiles++;
    const area=name.startsWith('docs/')?'docs':name.startsWith('scripts/')?'scripts':'other';
    const lines=content.split(/\r?\n/).flatMap((line,i)=>classify(line,owner).length?[i+1]:[]).slice(0,100);
    headFindings.push({object:id,area,categories:kinds,lines});
   }
  }
  if(pos!==data.length)throw new Error('Unexpected trailing Git batch bytes');
 }
 return {schemaVersion:1,head,scope:'Reachable local refs plus HEAD; unique blobs and commit objects <= 2 MiB; strict UTF-8 or BOM UTF-16. No unreachable objects, remote-only deleted refs, binary contents or image/document metadata examined.',totals,byCategory,headFindings,historyFindings};
}
if(require.main===module){
 try{
  const root=path.resolve(__dirname,'..'),report=audit(root),dir=path.join(root,'target');
  fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'privacy-audit.json'),JSON.stringify(report,null,2)+'\n');
  console.log('Privacy audit (candidates, not confirmed secrets): '+JSON.stringify({head:report.head,totals:report.totals,byCategory:report.byCategory}));
 }catch(e){console.error(e.message);process.exitCode=1;}
}
module.exports={classify,audit};
