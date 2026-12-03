import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import scanner from '../../scripts/audit-privacy-history.cjs';
test('audit detects historical candidates after removal, without emitting values',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'metube-privacy-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...args)=>execFileSync('git',['-C',root,...args],{stdio:'pipe'});
 git('init');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');
 fs.mkdirSync(path.join(root,'docs'));
 const file=path.join(root,'docs','fixture.md'),privatePath='C:\\Users\\SyntheticPerson\\Documents';
 fs.writeFileSync(file,privatePath+"\npassword='synthetic-only'\n");
 git('add','.');git('commit','-m','fixture before redaction');
 fs.writeFileSync(file,'Project root is configurable.\n');
 git('add','.');git('commit','-m','fixture after redaction');
 const report=scanner.audit(root),s=JSON.stringify(report);
 assert.equal(report.totals.commitObjects,2);
 assert.equal(report.totals.headCandidateFiles,0);
 assert.equal(report.byCategory['personal-home-path'],1);
 assert.equal(report.byCategory['credential-literal-candidate'],1);
 assert(!s.includes('SyntheticPerson'));assert(!s.includes('synthetic-only'));assert(!s.includes('fixture@example.invalid'));
});
test('URL is not a personal Windows path; placeholders do not invent a password',()=>{
 assert(!scanner.classify('http://127.0.0.1:8080/yingku/').includes('personal-home-path'));
 assert.deepEqual(scanner.classify('$appPassword=New-LocalPassword'),[]);
});
