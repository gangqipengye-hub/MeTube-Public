import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import gate from '../../scripts/check-release-assets.cjs';
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'metube-stage-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const stage=path.join(root,'input'),classes=path.join(root,'classes');
 const write=(dir,p,s)=>{const full=path.join(dir,p);fs.mkdirSync(path.dirname(full),{recursive:true});fs.writeFileSync(full,s);return full};
 write(stage,'webapp/static/index.html','fixture');
 const records=[
 ['theme-artwork','src/main/webapp/static/images/metube/private.jpg',stage,'webapp/static/images/metube/private.jpg'],
 ['brand-images','src/main/webapp/static/images/logo.svg',stage,'webapp/static/images/logo.svg'],
 ['background-audio','src/main/webapp/static/audio/private.mp3',stage,'webapp/static/audio/private.mp3'],
 ['source-rules','src/main/resources/anime-default-rules/fixture.json',classes,'anime-default-rules/fixture.json'],
 ['vendored-player','src/main/webapp/static/vendor/hls.min.js',stage,'webapp/static/vendor/hls.min.js']];
 const groups=records.map(([id,source,dir,rel])=>{const bytes=Buffer.from(id);write(dir,rel,bytes);return {id,reviewStatus:'pending',evidence:[],assets:[{path:source,gitBlobSha:gate.gitBlobSha(bytes),bytes:bytes.length}]}});
 return {stage,classes,inventory:{schemaVersion:1,groups,reviews:[]},write};
}
test('clean stage omits only inventoried private assets and preserves the independent release gate',t=>{
 const {stage,classes,inventory}=fixture(t);const result=gate.prepareCleanStage(stage,classes,inventory);
 assert.equal(result.omitted,4);assert.equal(result.retained,1);assert.equal(result.blockers.length,5);
 assert(!fs.existsSync(path.join(stage,'webapp/static/images/logo.svg')));
 assert(!fs.existsSync(path.join(classes,'anime-default-rules/fixture.json')));
 assert(fs.existsSync(path.join(classes,'metube-clean-template.flag')));
 assert(fs.existsSync(path.join(stage,'webapp/static/vendor/hls.min.js')));
});
test('unexpected or modified staged files fail before deletion',t=>{
 const {stage,classes,inventory,write}=fixture(t);
 const unknown=write(stage,'webapp/static/images/unreviewed.png','other');
 assert.throws(()=>gate.prepareCleanStage(stage,classes,inventory),/Unlisted staged asset/);fs.unlinkSync(unknown);
 write(stage,'webapp/static/images/logo.svg','modified');
 assert.throws(()=>gate.prepareCleanStage(stage,classes,inventory),/Staged asset changed/);
 assert(fs.existsSync(path.join(stage,'webapp/static/images/metube/private.jpg')));
});
