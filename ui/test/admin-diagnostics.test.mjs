import {test} from 'node:test';
import assert from 'node:assert/strict';
import diagnostics from '../../src/main/webapp/static/js/admin-diagnostics.js';
const {render,load,diagnosticRows,formatSummary}=diagnostics;
const full={databaseReachable:true,schemaChecksComplete:true,registrationGuardPresent:true,videoFingerprintPresent:true,sharedStoragePresent:true,enabledAnimeRules:7,pendingRetiredVideoFiles:0,cleanMode:false,mediaDirectoriesAppearWritable:true};
test('only fixed labels, validated aggregate counts and advisory status are rendered',()=>{const html=render(full);assert.match(html,/已连接/);assert.match(html,/全库启用番剧规则<\/td><td data-label="状态">7/);assert.match(html,/全库待清理文件记录<\/td><td data-label="状态">0/);assert.match(html,/表观可写/);assert.match(html,/不等于完整迁移/);assert.match(html,/data-diagnostics-copy/);assert.match(html,/复制诊断摘要/);});
test('unavailable is not zero, invalid values and private data never appear',()=>{const html=render({...full,enabledAnimeRules:-1,pendingRetiredVideoFiles:'<img src=x onerror=alert(1)>',databaseReachable:'PRIVATE_SECRET',schemaChecksComplete:false,sharedStoragePresent:false,path:'PRIVATE_SECRET',password:'PRIVATE_SECRET'});assert.match(html,/不可用/);assert.match(html,/未确认/);assert.doesNotMatch(html,/PRIVATE_SECRET|<img|onerror/);});
test('fetches one read-only endpoint and hides error or stale response',async()=>{let called=0;const html=await load(async(path,options,current)=>{called++;assert.equal(path,'/admin/diagnostics');assert.equal(options.method,undefined);assert(options.signal instanceof AbortSignal);assert(current());return full;},()=>true);assert.equal(called,1);assert.match(html,/运行自检/);assert.equal(await load(async()=>full,()=>false),'');assert.doesNotMatch(await load(async()=>{throw Error('PRIVATE_SECRET');},()=>true),/PRIVATE_SECRET/);});
test('aborts an unresponsive diagnostic without exposing error details',async()=>{let aborted=false;const html=await load((path,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>{aborted=true;reject(Error('PRIVATE_SECRET'));},{once:true})),()=>true,{timeout:5});assert(aborted);assert.match(html,/暂时无法获取诊断/);assert.doesNotMatch(html,/PRIVATE_SECRET/);});

test('clipboard summary has independent readable lines and never includes private fields or controls',()=>{
 const summary=formatSummary(diagnosticRows({...full,path:'C:\\Users\\private',password:'PRIVATE_SECRET'}));
 const lines=summary.split('\n');
 assert.equal(lines.length,12);
 assert.equal(lines[0],'运行自检');
 assert(lines.includes('数据库连接: 已连接'));
 assert(lines.includes('全库启用番剧规则: 7'));
 assert(lines.includes('全库待清理文件记录: 0'));
 assert.doesNotMatch(summary,/[A-Za-z]:\\|PRIVATE_SECRET|复制诊断摘要|返回系统统计|摘要已复制/);
 assert.match(formatSummary(diagnosticRows(null)),/^运行自检\n暂时无法获取诊断/);
 const invalid=formatSummary(diagnosticRows({...full,enabledAnimeRules:-1,databaseReachable:'PRIVATE_SECRET'}));
 assert.match(invalid,/全库启用番剧规则: 不可用/);
 assert.doesNotMatch(invalid,/PRIVATE_SECRET/);
});
