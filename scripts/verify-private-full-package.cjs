// Local full-experience Windows handoff. Never uploads, publishes or approves assets.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {spawnSync,execFileSync}=require('node:child_process');
const ROOT=path.resolve(__dirname,'..');
const fail=message=>{throw Error(message);};
const {verifyPrivateFullOutput,STAGES}=require('./verify-private-full-output.cjs');
const liveNames=new Set(['.git','.local','.tools','node_modules','desktop.properties','.desktop.lock','.desktop-clean','client.ini','mysql-client.ini','config.properties','ibdata1','mysql.ibd','manifest.sha256']);
function realDirectory(dir){
 const absolute=path.resolve(dir);
 for(let current=absolute;;current=path.dirname(current)){
  const entry=fs.lstatSync(current);
  if(entry.isSymbolicLink()||!entry.isDirectory())fail('Expected a real directory and ancestors: '+current);
  if(path.dirname(current)===current)break;
 }
 return absolute;
}
function sha256(file){
 const fd=fs.openSync(file,'r'),hash=crypto.createHash('sha256'),buf=Buffer.allocUnsafe(1024*1024);
 try{for(let n;(n=fs.readSync(fd,buf,0,buf.length,null))>0;)hash.update(buf.subarray(0,n));return hash.digest('hex');}
 finally{fs.closeSync(fd);}
}
function snapshot(dir,{image=false}={}){
 const root=realDirectory(dir),entries=new Map(),folded=new Set();
 function visit(folder,relative=''){
  for(const name of fs.readdirSync(folder).sort()){
   const rel=relative?relative+'/'+name:name,file=path.join(folder,name),st=fs.lstatSync(file),lower=rel.toLowerCase();
   if(folded.has(lower))fail('Case-colliding path: '+rel);folded.add(lower);
   if(st.isSymbolicLink()||(!st.isFile()&&!st.isDirectory()))fail('Linked or special entry: '+rel);
   if(image&&(liveNames.has(name.toLowerCase())||['data','media','app/mysql/data','app/media'].includes(lower)))fail('Possible private library entry: '+rel);
   if(st.isDirectory()){entries.set(rel,'directory');visit(file,rel);}
   else entries.set(rel,st.size+':'+sha256(file));
  }
 }
 visit(root);return entries;
}
function assertSame(expected,actual,label){
 if(expected.size!==actual.size)fail(label+': entry count differs');
 for(const [name,value] of expected)if(actual.get(name)!==value)fail(label+': mismatch '+name);
}
function assertImage(image){
 const tree=snapshot(image,{image:true});
 for(const name of ['MeTube.exe','runtime/bin/java.exe','app/yingku.jar','app/mysql/bin/mysqld.exe','app/mysql/bin/mysql.exe','app/webapp/static/index.html']){
  if(!/^\d+:[a-f0-9]{64}$/.test(tree.get(name)||'')||tree.get(name).startsWith('0:'))fail('Incomplete app image: '+name);
 }
 return tree;
}
function requireAbsent(file){try{fs.lstatSync(file);fail('Output already exists: '+file);}catch(error){if(error.code!=='ENOENT')throw error;}}
function command(program,args,{cwd=ROOT,capture=false}={}){
 const options={cwd,windowsHide:true};
 if(program.toLowerCase()==='powershell.exe'){
  // A PowerShell 7 module path inherited through Node can shadow Windows PowerShell 5.1 modules.
  options.env={...process.env};
  for(const name of Object.keys(options.env))if(name.toLowerCase()==='psmodulepath')delete options.env[name];
 }
 if(capture)return execFileSync(program,args,{...options,encoding:'utf8',maxBuffer:16*1024*1024});
 const result=spawnSync(program,args,{...options,stdio:'inherit'});
 if(result.error)throw result.error;
 if(result.status!==0)fail(program+' failed (exit '+result.status+', signal '+result.signal+')');
}
function git(...args){return command('git',args,{capture:true}).trim();}
function requireClean(sha){if(git('rev-parse','HEAD')!==sha||git('status','--porcelain','--untracked-files=no'))fail('Use the exact clean tracked worktree; do not discard changes.');}
function requireTrackedTree(relative){
 const tree=snapshot(path.join(ROOT,relative));
 const actual=[...tree].filter(([,v])=>v!=='directory').map(([n])=>relative+'/'+n).sort();
 const tracked=command('git',['ls-files','-z','--',relative],{capture:true}).split('\0').filter(Boolean).sort();
 if(actual.length!==tracked.length||actual.some((n,i)=>n!==tracked[i]))fail('Untracked, missing or ignored build input in '+relative);
 return tree;
}
function parseArgs(args){
 const options={};
 for(let i=0;i<args.length;i++){
  const key={'--icon':'icon','--output':'output'}[args[i]];
  if(!key||options[key]||!args[i+1]||args[i+1].startsWith('--'))fail('Usage: node scripts/verify-private-full-package.cjs [--icon <ICO>] [--output <new directory outside repository>]');
  options[key]=path.resolve(args[++i]);
 }
 return options;
}
function isInside(base,child){const rel=path.relative(base,child);return rel===''||(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep));}
function completeHandoff({pending,output,archive,sha,originalHash,stages,webappFiles,iconHash}){
 requireAbsent(output);
 if(JSON.stringify(stages)!==JSON.stringify(STAGES))fail('Incomplete verification stages');
 if(!/^[a-f0-9]{40}$/.test(sha)||path.dirname(archive)!==pending||path.basename(archive)!=='MeTube-private-full-'+sha.slice(0,12)+'.zip'||JSON.stringify(fs.readdirSync(pending))!==JSON.stringify([path.basename(archive)]))fail('Unexpected handoff contents or identity');
 const entry=fs.lstatSync(archive);if(!entry.isFile()||entry.isSymbolicLink()||!entry.size)fail('Invalid pending ZIP');
 const digest=sha256(archive);if(digest!==originalHash)fail('ZIP changed after extraction and tests');
 const name=path.basename(archive);
 const report={schemaVersion:1,sourceCommit:sha,packageMode:'full-private-experience',publicationApproved:false,localChecksPassed:true,completedStages:stages,webappFiles,iconSourceSha256:iconHash,archive:{name,bytes:fs.statSync(archive).size,sha256:digest},cloudCiVerified:false,physicalHardwareVerified:false,noviceUsabilityVerified:false};
 fs.writeFileSync(path.join(pending,'LOCAL-VERIFICATION.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 fs.writeFileSync(path.join(pending,'SHA256SUMS.txt'),digest+'  '+name+'\n',{flag:'wx'});
 fs.writeFileSync(path.join(pending,'PRIVATE-FULL-PREVIEW.txt'),'PRIVATE FULL EXPERIENCE ONLY. For authorized local testing; no public redistribution approval.\nSource commit: '+sha+'\nUnzip the entire MeTube folder; keep app and runtime beside MeTube.exe.\n',{flag:'wx'});
 // Success directory is not exposed until all checks complete. The pending ZIP stays private on failure.
 verifyPrivateFullOutput(pending,sha);
 fs.renameSync(pending,output);return report;
}
function main(args){
 if(process.platform!=='win32'||Number(process.versions.node.split('.')[0])<22)fail('Run on Windows with Node.js 22+ and the existing JDK 17/tool cache.');
 const options=parseArgs(args),sha=git('rev-parse','HEAD');if(!/^[a-f0-9]{40}$/.test(sha))fail('Invalid source commit.');
 requireClean(sha);
 const image=path.join(ROOT,'target','desktop','image','MeTube');
 if(options.output&&isInside(ROOT,options.output))fail('Output must be outside the repository.');
 if(options.output){realDirectory(path.dirname(options.output));requireAbsent(options.output);}
 const parent=options.output?path.dirname(options.output):realDirectory(os.tmpdir());
 if(isInside(ROOT,parent))fail('Private working directory must be outside the repository.');
 const session=fs.mkdtempSync(path.join(parent,'metube-full-'+sha.slice(0,8)+'-'));
 const output=options.output||path.join(session,'output'),pending=path.join(session,'pending'),extract=path.join(session,'extracted');
 fs.mkdirSync(pending);fs.mkdirSync(extract);
 const runNode=(...a)=>command(process.execPath,a);
 const ps=(script,...a)=>command('powershell.exe',['-NoProfile','-NonInteractive','-File',path.join(ROOT,'scripts',script),...a]);
 const psCommand=script=>command('powershell.exe',['-NoProfile','-NonInteractive','-Command',script]);
 const npm=verb=>psCommand("$ErrorActionPreference='Stop'; & npm.cmd --prefix ui "+verb+"; exit $LASTEXITCODE");
 const checkPorts=()=>psCommand("$ErrorActionPreference='Stop'; foreach($port in @(8080,3307,9234,9236)){$listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$port); try{$listener.ExclusiveAddressUse=$true;$listener.Start()}catch{throw ('Port '+$port+' occupied; close its application normally.')}finally{$listener.Stop()}}");
 const stages=[];const stage=(name,fn)=>{console.log('\n[Private full package] '+name);fn();stages.push(name);};
 console.log('Private working directory: '+session);
 try{
  let webapp;let iconHash=null;
  const inputs=new Map();
  const chosenIcon=options.icon||path.join(ROOT,'icons','metube.ico');
  let expectedIconHash=null;
  if(fs.existsSync(chosenIcon)){realDirectory(path.dirname(chosenIcon));const entry=fs.lstatSync(chosenIcon);if(entry.isSymbolicLink()||!entry.isFile()||entry.size>32*1024*1024)fail('Invalid icon input.');expectedIconHash=sha256(chosenIcon);}
  if(options.icon&&!expectedIconHash)fail('Explicit icon does not exist.');
  stage('source and asset audit',()=>{
   checkPorts();
   runNode('scripts/check-release-assets.cjs','--audit');
   webapp=requireTrackedTree('src/main/webapp');
   for(const dir of ['src/main/java','src/main/resources','database','ui/src'])inputs.set(dir,requireTrackedTree(dir));
   ps('test-powershell-syntax.ps1');
   runNode('--test','scripts/test-private-full-package.cjs','scripts/test-private-full-output.cjs');
  });
  stage('frontend build and tests',()=>{npm('ci');npm('run build');requireClean(sha);assertSame(webapp,requireTrackedTree('src/main/webapp'),'Frontend build');npm('test');runNode('scripts/test-release-viewport.mjs');});
  stage('Java tests and full package',()=>{ps('maven.ps1','--offline','test');ps('package-windows.ps1',...(options.icon?['-IconPath',options.icon]:[]));requireClean(sha);});
  const tree=assertImage(image);
  let archive,originalHash,unpacked;
  stage('full image and archive',()=>{
   assertSame(webapp,snapshot(path.join(image,'app','webapp')),'Full webapp bytes');
   const jar=command('tar.exe',['-tf',path.join(image,'app','yingku.jar')],{capture:true}).split(/\r?\n/);
   if(jar.includes('metube-clean-template.flag'))fail('Unexpected CleanTemplate marker in full image.');
   const embeddedInput=path.join(ROOT,'target','desktop','launcher.ico');
   if(fs.existsSync(embeddedInput)){iconHash=sha256(embeddedInput);if(iconHash!==expectedIconHash)fail('Icon source bytes differ from jpackage input.');}
   else if(expectedIconHash)fail('Missing jpackage icon input.');
   archive=path.join(pending,'MeTube-private-full-'+sha.slice(0,12)+'.zip');
   command('tar.exe',['-a','-cf',archive,'-C',path.dirname(image),'MeTube']);
   originalHash=sha256(archive);
   command('tar.exe',['-xf',archive,'-C',extract]);
   if(JSON.stringify(fs.readdirSync(extract))!==JSON.stringify(['MeTube']))fail('Unexpected extracted archive roots.');
   unpacked=path.join(extract,'MeTube');
   assertSame(tree,assertImage(unpacked),'Extracted Windows image');
  });
  stage('extracted desktop startup and backup/restore',()=>ps('test-desktop-package.ps1','-ImageRoot',unpacked));
  stage('extracted native browser playback',()=>runNode('scripts/test-packaged-browser.mjs',unpacked));
  stage('extracted existing-library upgrade',()=>runNode('scripts/test-packaged-upgrade.mjs',unpacked));
  stage('unchanged image and source',()=>{assertSame(tree,assertImage(image),'Original Windows image');assertSame(tree,assertImage(unpacked),'Extracted Windows image after smoke');requireClean(sha);assertSame(webapp,requireTrackedTree('src/main/webapp'),'Source webapp after smoke');for(const [dir,before] of inputs)assertSame(before,requireTrackedTree(dir),'Build input '+dir);checkPorts();});
  const report=completeHandoff({pending,output,archive,sha,originalHash,stages,webappFiles:[...webapp.values()].filter(v=>v!=='directory').length,iconHash});
  console.log('Private verified ZIP: '+path.join(output,report.archive.name));console.log('SHA-256: '+report.archive.sha256);console.log('Publication approved: false');
 }catch(error){console.error('FAILED. No successful handoff was created. Private diagnostic files remain in '+session);throw error;}
}
if(require.main===module){try{main(process.argv.slice(2));}catch(error){console.error(error.message);process.exitCode=1;}}
module.exports={snapshot,assertSame,assertImage,sha256,realDirectory,parseArgs,isInside,completeHandoff,command,STAGES};
