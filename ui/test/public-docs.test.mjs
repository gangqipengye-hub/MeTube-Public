import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access} from 'node:fs/promises';
const root=new URL('../../',import.meta.url);
test('public newcomer and contributor docs describe the actual source edition and no default administrator',async()=>{
 for(const name of ['README.md','CONTRIBUTING.md','SECURITY.md','CHANGELOG.md']){
  const text=await readFile(new URL(name,root),'utf8');
  assert.doesNotMatch(text,/[A-Z]:\\Users\\[^\\\s]+|[A-Z]:\\yingku\b|aka\.doubaocdn\.com/i);
 }
 const readme=await readFile(new URL('README.md',root),'utf8');
 assert.match(readme,/Quick start/);assert.match(readme,/Public source edition/);
 assert.match(readme,/没有附带 Windows 安装包/);
 assert.match(readme,/第三方.*保留各自许可/);
 assert.match(readme,/No default administrator credential/);
 for(const script of ['scripts/setup.ps1','scripts/start.ps1','scripts/stop.ps1','scripts/start-clean.ps1','scripts/maven.ps1','Start-MeTube-Clean.cmd','CONTRIBUTING.md','SECURITY.md','CHANGELOG.md'])await access(new URL(script,root));
});

test('reviewable source docs have working internal paths and retain checked-in license texts',async()=>{
 const docs=['README.md','CONTRIBUTING.md','SECURITY.md','CHANGELOG.md','THIRD-PARTY-NOTICES.md','docs/source-distribution.md','docs/release/source-only-build.md','docs/release/publication-gates.md','docs/release/quickstart-and-demo.md','docs/release/dependency-licenses.md'];
 for(const name of docs){
  const url=new URL(name,root),text=await readFile(url,'utf8');
  for(const match of text.matchAll(/\[[^\]]+\]\(([^)\s]+)\)/g)){
   const href=match[1];if(/^(?:https?:|mailto:|#)/i.test(href))continue;
   const dest=new URL(href.split('#')[0],url);assert.ok(dest.href.startsWith(root.href),name+': '+href);
   await access(dest);
  }
 }
 for(const name of ['react-MIT.txt','react-dom-MIT.txt','three-MIT.txt','react-bits-LICENSE.md','hls-LICENSE.txt','Apache-2.0.txt','scheduler-MIT.txt']){
  const text=await readFile(new URL('src/main/webapp/static/licenses/'+name,root),'utf8');
  assert.match(text,/permission|license/i);
 }
});

test('private v1.0.0 target derives Windows version from the Maven project',async()=>{
 const pom=await readFile(new URL('pom.xml',root),'utf8'),pack=await readFile(new URL('scripts/package-windows.ps1',root),'utf8');
 assert.match(pom,/<artifactId>yingku<\/artifactId><version>1\.0\.0<\/version>/);
 assert.match(pack,/\$appVersion = \[string\]\$pom\.project\.version/);
 assert.doesNotMatch(pack,/\$appVersion\s*=\s*['"]\d/);
});
