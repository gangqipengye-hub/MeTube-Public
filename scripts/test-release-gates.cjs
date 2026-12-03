'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {test}=require('node:test');
const {reviewBlockers,assertProjectReviewSchema,inspect}=require('./check-release-assets.cjs');
const {verify,allowed}=require('./export-clean-source.cjs');
const item=(id,reviewStatus='pending',evidence=[])=>({id,reviewStatus,evidence,assets:[]});
test('only unique valid review records with explicit evidence may pass',()=>{
 const inv={schemaVersion:1,groups:[item('asset')],reviews:[item('license','approved',[])]};
 assert.deepEqual(reviewBlockers(inv),['asset','license']);
 inv.reviews[0].evidence=['Reviewed upstream notice'];
 assert.deepEqual(reviewBlockers(inv),['asset']);
 assert.throws(()=>reviewBlockers({...inv,reviews:[item('asset')]}),/duplicate/);
 assert.throws(()=>reviewBlockers({...inv,reviews:[item('other','typo')]}),/Invalid/);
});
test('empty LICENSE or directory named LICENSE does not clear gate',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'metube-gates-'));
 try{
  const inv={schemaVersion:1,groups:[],reviews:[]},license=path.join(dir,'LICENSE');
  for(const state of ['missing','empty','whitespace','directory']){
   if(state==='empty')fs.writeFileSync(license,'');
   if(state==='whitespace')fs.writeFileSync(license,' \r\n\t');
   if(state==='directory'){fs.unlinkSync(license);fs.mkdirSync(license);}
   assert.deepEqual(inspect(dir,inv).blockers,['missing-root-LICENSE']);
  }
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('rewritten candidate manifest cannot omit required files or source identity',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'metube-export-gates-'));
 try{
  const manifest=path.join(dir,'CLEAN-SOURCE-CANDIDATE.json');
  const write=sourceCommit=>fs.writeFileSync(manifest,JSON.stringify({schemaVersion:1,publicationApproved:false,sourceCommit,files:[]}));
  write('invalid');assert.throws(()=>verify(dir),/Invalid candidate manifest/);
  write('a'.repeat(40));assert.throws(()=>verify(dir),/Missing required candidate file/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('production review schema cannot omit or move required gate IDs',()=>{
 const groups=['theme-artwork','theme-icons','brand-images','background-audio','vendored-player','mysql-catalog','source-rules'];
 const reviews=['project-license','react-bits','gsap','dependencies','mysql-jdk','history','demo-media'];
 const inventory={schemaVersion:1,groups:groups.map(id=>item(id)),reviews:reviews.map(id=>item(id))};
 assert.doesNotThrow(()=>assertProjectReviewSchema(inventory));
 for(const field of ['groups','reviews'])for(const id of inventory[field].map(x=>x.id)){
  assert.throws(()=>assertProjectReviewSchema({...inventory,[field]:inventory[field].filter(x=>x.id!==id)}),/Missing required publication review/);
 }
 const moved={...inventory,groups:[...inventory.groups,inventory.reviews[0]],reviews:inventory.reviews.slice(1)};
 assert.throws(()=>assertProjectReviewSchema(moved),/Missing required publication review: project-license/);
});
test('asset scope must be a real directory',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'metube-scope-'));
 try{
  fs.writeFileSync(path.join(dir,'icons'),'not a directory');
  assert.throws(()=>inspect(dir,{schemaVersion:1,groups:[],reviews:[]}),/Unsafe asset directory: icons/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('asset scan refuses a linked intermediate directory',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'metube-scope-parent-'));
 try{
  const external=path.join(dir,'external'),root=path.join(dir,'root');
  fs.mkdirSync(path.join(external,'main/webapp/static/images'),{recursive:true});
  fs.mkdirSync(root);
  fs.symlinkSync(external,path.join(root,'src'),'junction');
  assert.throws(()=>inspect(root,{schemaVersion:1,groups:[],reviews:[]}),/Unsafe asset directory: src/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('clean source retains the complete private ZIP verification test dependency graph, not private media',()=>{
 const names=['test-private-full-package.cjs','test-private-full-output.cjs','verify-private-full-package.cjs','verify-private-full-output.cjs'];
 for(const name of names){
  assert(allowed('scripts/'+name),'missing export input: '+name);
  assert(fs.statSync(path.join(__dirname,name)).isFile(),'missing file: '+name);
 }
 for(const name of ['icons/metube.ico','src/main/webapp/static/images/metube/background.jpg','src/main/webapp/static/audio/login-bgm.mp3','.local/config.properties','target/desktop/image/MeTube/MeTube.exe'])assert(!allowed(name),'unexpected private input: '+name);
});
