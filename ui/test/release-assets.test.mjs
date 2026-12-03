import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import gate from '../../scripts/check-release-assets.cjs';

test('pending or undocumented approval cannot satisfy a release review', () => {
  const fixture = { schemaVersion: 1, groups: [{id:'art', reviewStatus:'pending', evidence:['source']}], reviews: [{id:'license', reviewStatus:'approved', evidence:[]}] };
  assert.deepEqual(gate.reviewBlockers(fixture), ['art','license']);
  fixture.groups[0].reviewStatus='approved';
  fixture.reviews[0].evidence=['approved review record'];
  assert.deepEqual(gate.reviewBlockers(fixture), []);
});

test('release inventory detects changed or newly added assets and missing license', () => {
  const root=mkdtempSync(join(tmpdir(),'metube-release-'));
  try {
    mkdirSync(join(root,'icons'));
    const file=join(root,'icons','original.svg');
    const bytes=Buffer.from('fixture');
    writeFileSync(file,bytes);
    const fixture={schemaVersion:1,groups:[{id:'art',reviewStatus:'approved',evidence:['fixture'],assets:[{path:'icons/original.svg',gitBlobSha:gate.gitBlobSha(bytes),bytes:bytes.length}]}],reviews:[]};
    assert.deepEqual(gate.inspect(root,fixture),{assets:1,blockers:['missing-root-LICENSE']});
    writeFileSync(join(root,'LICENSE'),'fixture');
    assert.deepEqual(gate.inspect(root,fixture),{assets:1,blockers:[]});
    writeFileSync(file,'modified');
    assert.throws(()=>gate.inspect(root,fixture),/Asset changed/);
    writeFileSync(file,bytes);
    writeFileSync(join(root,'icons','new.svg'),'new');
    assert.throws(()=>gate.inspect(root,fixture),/Unlisted asset/);
  } finally { rmSync(root,{recursive:true,force:true}); }
});
