// Release inventory check: no network, dependencies or secret values.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const SCOPES = ['icons','src/main/webapp/static/images','src/main/webapp/static/audio','src/main/webapp/static/vendor','scripts/assets','src/main/resources/anime-default-rules'];
const EXCLUDED = new Set(['src/main/webapp/static/audio/README.txt']);
const REQUIRED_GROUPS=['theme-artwork','theme-icons','brand-images','background-audio','vendored-player','mysql-catalog','source-rules'];
const REQUIRED_REVIEWS=['project-license','react-bits','gsap','dependencies','mysql-jdk','history','demo-media'];
function assertProjectReviewSchema(inventory){
  reviewBlockers(inventory);
  for(const [items,required] of [[inventory.groups,REQUIRED_GROUPS],[inventory.reviews,REQUIRED_REVIEWS]]){
    const ids=new Set(items.map(item=>item.id));
    for(const id of required)if(!ids.has(id))throw Error('Missing required publication review: '+id);
  }
}
function gitBlobSha(bytes) {
  return crypto.createHash('sha1').update(Buffer.from('blob ' + bytes.length + '\0')).update(bytes).digest('hex');
}
function scanAssets(root) {
  const files = [];
  function walk(relative) {
    const absolute = path.join(root, relative);
    let stat;
    try { stat=fs.lstatSync(absolute); } catch(e) { if(e.code==='ENOENT')return;throw e; }
    if(stat.isSymbolicLink()||!stat.isDirectory())throw Error('Unsafe asset directory: '+relative);
    for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
      const next = relative + '/' + entry.name;
      if (entry.isSymbolicLink()) throw new Error('Unexpected asset symlink: ' + next);
      if (entry.isDirectory()) walk(next);
      else if (entry.isFile() && !EXCLUDED.has(next)) files.push(next);
    }
  }
  // Check every intermediate directory before a scoped scan; lstat on only the
  // final directory would follow a linked parent into a different tree.
  for(const scope of SCOPES){
    let current=root,missing=false;
    for(const part of scope.split('/')){
      current=path.join(current,part);
      let st;
      try{st=fs.lstatSync(current);}catch(error){if(error.code==='ENOENT'){missing=true;break;}throw error;}
      if(st.isSymbolicLink()||!st.isDirectory())throw Error('Unsafe asset directory: '+path.relative(root,current).split(path.sep).join('/'));
    }
    if(!missing)walk(scope);
  }
  return files.sort();
}
function reviewBlockers(inventory) {
  const blockers = [];
  if (inventory.schemaVersion !== 1 || !Array.isArray(inventory.groups) || !Array.isArray(inventory.reviews)) throw new Error('Unsupported release inventory');
  const ids = new Set();
  for (const item of [...inventory.groups, ...inventory.reviews]) {
    if (!item || typeof item.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(item.id) || ids.has(item.id) || !['pending','approved'].includes(item.reviewStatus) || !Array.isArray(item.evidence) || item.evidence.some(v => typeof v !== 'string')) throw new Error('Invalid or duplicate release review record');
    ids.add(item.id);
    const evidence = Array.isArray(item.evidence) && item.evidence.some(v => typeof v === 'string' && v.trim());
    if (item.reviewStatus !== 'approved' || !evidence) blockers.push(item.id);
  }
  return blockers;
}
function inspect(root, inventory) {
  const blockers = reviewBlockers(inventory);
  const listed = new Map();
  for (const group of inventory.groups) {
    if (!Array.isArray(group.assets)) throw new Error('Invalid group: ' + group.id);
    for (const entry of group.assets) {
      if (typeof entry.path !== 'string' || listed.has(entry.path) || !/^[0-9a-f]{40}$/.test(entry.gitBlobSha)) throw new Error('Invalid or duplicate asset record');
      listed.set(entry.path, entry);
    }
  }
  const actual = scanAssets(root);
  const actualSet = new Set(actual);
  const problems = [];
  for (const relative of actual) {
    const expected = listed.get(relative);
    if (!expected) { problems.push('Unlisted asset: ' + relative); continue; }
    const bytes = fs.readFileSync(path.join(root, relative));
    if (bytes.length !== expected.bytes || gitBlobSha(bytes) !== expected.gitBlobSha) problems.push('Asset changed: ' + relative);
  }
  for (const relative of listed.keys()) if (!actualSet.has(relative)) problems.push('Missing listed asset: ' + relative);
  if (problems.length) throw new Error(problems.join('\n'));
  const license = path.join(root, 'LICENSE');
  if (!fs.existsSync(license) || !fs.lstatSync(license).isFile() || fs.statSync(license).size === 0 || !fs.readFileSync(license,'utf8').trim()) blockers.push('missing-root-LICENSE');
  return { assets: actual.length, blockers };
}
// Work only on dedicated, freshly copied staging trees, never the repository assets.
const OMIT_GROUPS=new Set(['theme-artwork','theme-icons','brand-images','background-audio','source-rules']);
function walkFiles(root){
  const out=[];
  function walk(dir,rel){
    if(!fs.existsSync(dir))return;
    if(fs.lstatSync(dir).isSymbolicLink())throw new Error('Staged symlink: '+rel);
    for(const e of fs.readdirSync(dir,{withFileTypes:true})){
      const name=rel?rel+'/'+e.name:e.name,p=path.join(dir,e.name);
      if(e.isSymbolicLink())throw new Error('Staged symlink: '+name);
      if(e.isDirectory())walk(p,name);else if(e.isFile())out.push(name);else throw new Error('Unexpected staged entry: '+name);
    }
  }
  walk(root,'');return out.sort();
}
function stageAssetMap(inventory){
  const map=new Map();
  for(const g of inventory.groups)for(const e of g.assets){
    let relative=e.path.startsWith('src/main/webapp/')?'webapp/'+e.path.slice('src/main/webapp/'.length):e.path.startsWith('src/main/resources/anime-default-rules/')?'classes/'+e.path.slice('src/main/resources/'.length):null;
    if(relative){if(map.has(relative))throw new Error('Duplicate staged record');map.set(relative,{...e,omit:OMIT_GROUPS.has(g.id)});}
  }
  return map;
}
function stagedCandidates(stage,classes){
  if(!fs.existsSync(path.join(stage,'webapp','static','index.html'))||!fs.existsSync(classes))throw new Error('Missing clean staging inputs');
  return [...walkFiles(path.join(stage,'webapp')).map(p=>'webapp/'+p),...walkFiles(classes).filter(p=>p.startsWith('anime-default-rules/')).map(p=>'classes/'+p)].filter(p=>/^webapp\/static\/(?:images|audio|vendor)\//.test(p)||p.startsWith('classes/'));
}
function actualPath(stage,classes,rel){
  return rel.startsWith('classes/')?path.join(classes,rel.slice(8)):path.join(stage,rel);
}
function inspectCleanStage(stage,classes,inventory,{prepared=false}={}){
  const map=stageAssetMap(inventory),actual=stagedCandidates(stage,classes),seen=new Set(actual);
  for(const rel of actual){
    if(rel==='webapp/static/audio/README.txt'&&!prepared)continue;
    const item=map.get(rel);
    if(!item)throw new Error('Unlisted staged asset: '+rel);
    if(prepared&&item.omit)throw new Error('Unapproved asset in clean template: '+rel);
    const bytes=fs.readFileSync(actualPath(stage,classes,rel));
    if(bytes.length!==item.bytes||gitBlobSha(bytes)!==item.gitBlobSha)throw new Error('Staged asset changed: '+rel);
  }
  for(const [rel,item] of map)if((!prepared||!item.omit)&&!seen.has(rel))throw new Error('Missing staged asset: '+rel);
  if(prepared&&!fs.existsSync(path.join(classes,'metube-clean-template.flag')))throw new Error('Missing immutable clean-mode marker');
  return {retained:[...map.values()].filter(e=>!e.omit).length,omitted:[...map.values()].filter(e=>e.omit).length,blockers:reviewBlockers(inventory)};
}
function prepareCleanStage(stage,classes,inventory){
  inspectCleanStage(stage,classes,inventory);
  for(const [rel,item] of stageAssetMap(inventory))if(item.omit)fs.unlinkSync(actualPath(stage,classes,rel));
  const audioReadme=path.join(stage,'webapp','static','audio','README.txt');
  if(fs.existsSync(audioReadme))fs.unlinkSync(audioReadme);
  const marker=path.join(classes,'metube-clean-template.flag');
  const markerText='Always enable clean preview in this private candidate.\n';
  if(fs.existsSync(marker)){
    if(fs.lstatSync(marker).isSymbolicLink()||fs.readFileSync(marker,'utf8')!==markerText)throw new Error('Unexpected existing clean marker');
  }else fs.writeFileSync(marker,markerText,{flag:'wx'});
  return inspectCleanStage(stage,classes,inventory,{prepared:true});
}
function main() {
  const root = path.resolve(__dirname, '..');
  const args = process.argv.slice(2);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'docs/release/asset-inventory.json'), 'utf8'));
  assertProjectReviewSchema(manifest);
  if(args[0]==='--clean-stage'&&args.length===1){
    // No arbitrary paths accepted from CLI; these must be the dedicated package workspace.
    const work=path.join(root,'target','desktop-clean'),stage=path.join(work,'input'),classes=path.join(work,'classes');
    for(const p of [path.join(root,'target'),work,stage,classes])if(fs.lstatSync(p).isSymbolicLink())throw new Error('Refuse linked clean staging directories');
    const result=prepareCleanStage(stage,classes,manifest);
    console.log('Clean template stage: '+result.omitted+' unapproved web/rule files omitted; '+result.retained+' inventoried asset(s) retained; '+result.blockers.length+' reviews remain open. PRIVATE CANDIDATE ONLY.');
    return;
  }
  if (args.length > 1 || (args.length && !['--audit','--release'].includes(args[0]))) throw new Error('Usage: node scripts/check-release-assets.cjs [--audit|--release|--clean-stage]');
  const result = inspect(root, manifest);
  console.log('Release asset inventory: ' + result.assets + ' files verified, ' + result.blockers.length + ' unresolved review gates.');
  if (result.blockers.length) console.log('Open gate IDs: ' + result.blockers.join(', '));
  if (args[0] === '--release' && fs.existsSync(path.join(root,'CLEAN-SOURCE-CANDIDATE.json'))) throw new Error('Private clean source candidate is not approved for distribution.');
  if (args[0] === '--release' && result.blockers.length) throw new Error('Public distribution blocked: ' + result.blockers.join(', '));
}
if (require.main === module) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { gitBlobSha, reviewBlockers, assertProjectReviewSchema, inspect, prepareCleanStage, inspectCleanStage };
