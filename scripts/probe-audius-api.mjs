/* Real, metadata-only diagnostic: never fetch audio bytes or print signed URLs. */
import audius from '../src/main/webapp/static/js/audius.js';
const query=(process.argv[2]||'lofi').trim();
const client=audius.createClient();
const report={at:new Date().toISOString(),query,metadataOnly:true,tracks:[],result:'INCOMPLETE'};
try{
 const page=await client.search(query);
 report.returned=page.tracks.length;report.restricted=page.tracks.filter(t=>t.reason).length;
 for(const track of page.tracks.filter(t=>!t.reason).slice(0,2)){
  const result=await client.resolve(track.trackId);
  const {trackId,title,artist,duration,sourceUrl}=result.track;
  report.tracks.push({trackId,title,artist,duration,sourceUrl,officialHttpsStreamResolved:!!result.url});
 }
 if(report.tracks.length!==2)throw new Error('Fewer than two eligible tracks; try a different search.');
 report.result='METADATA_AND_STREAM_URL_ONLY_PASS';
}catch(e){report.errorCode=e.code||'unknown';report.error=String(e.message||'request failed');process.exitCode=1;}
console.log(JSON.stringify(report,null,2));
