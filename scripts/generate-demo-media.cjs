// Synthetic test footage and timed text. No network, media library, or database access.
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const repo=path.resolve(__dirname,'..');
function inside(parent,child){
 const rel=path.relative(parent,child);return !rel||(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep));
}
function generate(requested){
 const parent=fs.realpathSync(path.dirname(path.resolve(requested))),dir=path.join(parent,path.basename(path.resolve(requested)));
 if(inside(fs.realpathSync(repo),dir))throw Error('Demo directory must be outside the repository');
 if(process.env.METUBE_DATA_DIR&&inside(path.resolve(process.env.METUBE_DATA_DIR),dir))throw Error('Refusing to generate inside a media library');
 if(fs.existsSync(dir))throw Error('Demo directory must not exist');
 const ffmpeg=process.env.METUBE_FFMPEG||'ffmpeg';
 execFileSync(ffmpeg,['-version'],{stdio:'ignore',windowsHide:true,timeout:15000});
 fs.mkdirSync(dir);
 try{
  const encode=(args,file)=>execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-nostdin','-n',...args,path.join(dir,file)],{stdio:'pipe',windowsHide:true,timeout:120000});
  encode(['-f','lavfi','-i','testsrc2=size=640x360:rate=30','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','12','-c:v','libx264','-threads','2','-preset','fast','-pix_fmt','yuv420p','-c:a','aac','-af','volume=0.15','-movflags','+faststart'],'metube-demo.mp4');
  encode(['-f','lavfi','-i','sine=frequency=330:sample_rate=44100','-t','8','-af','volume=0.12,afade=t=in:d=0.15,afade=t=out:st=7.5:d=0.5','-c:a','pcm_s16le'],'metube-demo.wav');
  const cues=[['00:00:00.500','00:00:03.500','Original generated test pattern'],['00:00:04.000','00:00:07.000','Seek / subtitle offset / playback speed'],['00:00:08.000','00:00:11.500','Synthetic demo complete']];
  const put=(name,value)=>fs.writeFileSync(path.join(dir,name),value,{flag:'wx'});
  put('metube-demo.srt',cues.map(([a,b,t],i)=>String(i+1)+'\n'+a.replace('.',',')+' --> '+b.replace('.',',')+'\n'+t).join('\n\n')+'\n');
  put('metube-demo.vtt','WEBVTT\n\n'+cues.map(([a,b,t])=>a+' --> '+b+'\n'+t).join('\n\n')+'\n');
  put('metube-demo.lrc','[ti:MeTube synthetic fixture]\n[00:00.00]Generated tone begins\n[00:02.50]Timed text checkpoint\n[00:05.50]Demo ends soon\n');
  put('README.txt','All media is generated from FFmpeg built-in test patterns and sine waves; no downloaded or imported material.\nUse a NEW isolated METUBE_DATA_DIR, create a disposable administrator, then manually import MP4 and WAV.\nPlay MP4, import SRT or VTT, adjust offset, send a synthetic danmaku, seek and use loop.\nPlay WAV, import LRC, test seek and lyrics delay. No bundled anime source is required.\nKeep real libraries untouched.\n');
  const files=fs.readdirSync(dir).sort().map(name=>{const bytes=fs.readFileSync(path.join(dir,name));return {name,bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')};});
  put('manifest.json',JSON.stringify({schemaVersion:1,synthetic:true,autoImported:false,files},null,2)+'\n');
  return {files:files.length+1,videoSeconds:12,audioSeconds:8};
 }catch(error){fs.rmSync(dir,{recursive:true,force:true});throw error;}
}
if(require.main===module){
 try{if(process.argv.length!==3)throw Error('Usage: node scripts/generate-demo-media.cjs <new external directory>');console.log('Synthetic fixture generated: '+JSON.stringify(generate(process.argv[2])));}
 catch(error){console.error(error.message);process.exitCode=1;}
}
module.exports={generate};
