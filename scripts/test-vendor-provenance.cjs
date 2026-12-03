// Verify registry tarball integrity and compare vendored HLS bytes without installing or executing it.
'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const version='1.5.17',root=path.resolve(__dirname,'..');
// Resolve the actual CLI, never invoke a .cmd through a shell.
function npmCli(){
 const dirs=[path.dirname(process.execPath),...(process.env.PATH||'').split(path.delimiter).filter(Boolean)];
 const candidates=[];
 if(process.env.npm_execpath&&path.basename(process.env.npm_execpath).toLowerCase()==='npm-cli.js')candidates.push(process.env.npm_execpath);
 for(const dir of dirs){
  candidates.push(path.join(dir,'node_modules','npm','bin','npm-cli.js'),path.join(dir,'..','lib','node_modules','npm','bin','npm-cli.js'),path.join(dir,'..','share','nodejs','npm','bin','npm-cli.js'));
  if(process.platform!=='win32')try{const resolved=fs.realpathSync(path.join(dir,'npm'));if(path.basename(resolved)==='npm-cli.js')candidates.push(resolved);}catch{}
 }
 for(const candidate of candidates)try{if(fs.statSync(candidate).isFile())return fs.realpathSync(candidate);}catch{}
 throw Error('npm-cli.js not found beside Node or on PATH; install Node.js with npm.');
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'metube-hls-review-'));
const sha256=b=>crypto.createHash('sha256').update(b).digest('hex');
try{
 const pack=JSON.parse(execFileSync(process.execPath,[npmCli(),'pack','--ignore-scripts','--json','--registry=https://registry.npmjs.org','hls.js@'+version,'--pack-destination',tmp],{encoding:'utf8',timeout:120000}));
 if(pack.length!==1||pack[0].name!=='hls.js'||pack[0].version!==version||pack[0].filename!=='hls.js-'+version+'.tgz')throw Error('Unexpected npm artifact metadata');
 const tarball=path.join(tmp,pack[0].filename),bytes=fs.readFileSync(tarball);
 const integrity='sha512-'+crypto.createHash('sha512').update(bytes).digest('base64');
 if(pack[0].integrity!==integrity)throw Error('npm tarball integrity mismatch');
 const list=execFileSync('tar',['-tzf',tarball],{encoding:'utf8',timeout:15000}).split(/\r?\n/).filter(Boolean);
 const upstream=execFileSync('tar',['-xOzf',tarball,'package/dist/hls.min.js'],{maxBuffer:8*1024*1024,timeout:15000});
 const local=fs.readFileSync(path.join(root,'src/main/webapp/static/vendor/hls.min.js'));
 const metadata=JSON.parse(execFileSync('tar',['-xOzf',tarball,'package/package.json'],{encoding:'utf8',timeout:15000}));
 if(metadata.version!==version||metadata.name!=='hls.js')throw Error('Unexpected package identity');
 const noticeBytes=list.filter(x=>/^package\/(?:LICENSE|NOTICE|COPYING)(?:[._-][^/]*)?$/i.test(x)).sort().map((name,i)=>{
  const bytes=execFileSync('tar',['-xOzf',tarball,name],{timeout:15000,maxBuffer:4*1024*1024});
  if(!bytes.length)throw Error('Empty HLS notice');
  return {name,file:'notice-'+String(i+1).padStart(3,'0')+'.txt',sha256:sha256(bytes),bytes};
 });
 const notices=noticeBytes.map(({bytes,...entry})=>({...entry,bytes:bytes.length}));
 const report={schemaVersion:1,publicationApproved:false,version,declaredLicense:metadata.license,registry:'https://registry.npmjs.org',tarballIntegrity:integrity,local:{bytes:local.length,sha256:sha256(local)},upstream:{bytes:upstream.length,sha256:sha256(upstream)},exactByteMatch:local.equals(upstream),noticeFiles:notices};
 console.log('HLS provenance evidence: '+JSON.stringify(report));
 if(!report.exactByteMatch||!notices.some(n=>/^package\/LICENSE/i.test(n.name)))throw Error('HLS byte identity or upstream license verification failed');
 if(process.argv[3]){
  if(!process.argv[2])throw Error('Notice output requires a report');
  fs.mkdirSync(process.argv[3]);
  for(const notice of noticeBytes)fs.writeFileSync(path.join(process.argv[3],notice.file),notice.bytes,{flag:'wx'});
 }
 if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n',{flag:'wx'});
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
