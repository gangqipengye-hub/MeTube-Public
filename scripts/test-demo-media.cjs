const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {generate}=require('./generate-demo-media.cjs');
const captions=require('../src/main/webapp/static/js/subtitles.js'),lyrics=require('../src/main/webapp/static/js/local-lyrics.js');
test('generated demo has decodable local media, matching timed text and a verified manifest',t=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'metube-demo-'));t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
 const dir=path.join(temp,'fixture');assert.deepEqual(generate(dir),{files:7,videoSeconds:12,audioSeconds:8});
 const probe=file=>JSON.parse(execFileSync(process.env.METUBE_FFPROBE||'ffprobe',['-v','error','-show_streams','-show_format','-of','json',path.join(dir,file)],{encoding:'utf8'}));
 const video=probe('metube-demo.mp4'),audio=probe('metube-demo.wav');
 assert(video.streams.some(s=>s.codec_name==='h264'&&s.width===640&&s.height===360));assert(video.streams.some(s=>s.codec_name==='aac'));
 assert(Math.abs(Number(video.format.duration)-12)<.2);assert(Math.abs(Number(audio.format.duration)-8)<.2);assert(audio.streams.some(s=>s.codec_name==='pcm_s16le'));
 const read=name=>fs.readFileSync(path.join(dir,name),'utf8');
 const srt=captions.parse(read('metube-demo.srt'),'metube-demo.srt'),vtt=captions.parse(read('metube-demo.vtt'),'metube-demo.vtt');
 assert.deepEqual(srt,vtt);assert.equal(srt.length,3);assert.equal(captions.shift(srt,.25)[0].start,750);
 const lrc=lyrics.parse(read('metube-demo.lrc'));assert.equal(lrc.length,3);assert.equal(lyrics.activeIndex(lrc,3),1);
 const manifest=JSON.parse(read('manifest.json'));assert.equal(manifest.autoImported,false);assert.equal(manifest.synthetic,true);
 for(const e of manifest.files){const b=fs.readFileSync(path.join(dir,e.name));assert.equal(b.length,e.bytes);assert.equal(crypto.createHash('sha256').update(b).digest('hex'),e.sha256);}
 assert.throws(()=>generate(dir),/must not exist/);
});
