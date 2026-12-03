import { build } from 'esbuild';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ui = dirname(fileURLToPath(import.meta.url));
const output = resolve(ui, '../src/main/webapp/static');
const cacheKeys = new Map();

async function bundle(entry, jsName, cssName) {
  const result = await build({
    entryPoints: [resolve(ui, entry)],
    outfile: resolve(output, `js/${jsName}`),
    bundle: true,
    write: false,
    minify: true,
    jsx: 'automatic',
    format: 'iife',
    target: ['es2020'],
    define: { 'process.env.NODE_ENV': '"production"' },
    legalComments: 'eof'
  });
  for (const file of result.outputFiles) {
    const path = file.path.endsWith('.css') ? resolve(output, `css/${cssName}`) : file.path;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, file.contents);
    cacheKeys.set(file.path.endsWith('.css')?cssName:jsName,createHash('sha256').update(file.contents).digest('hex').slice(0,12));
    console.log(`${path}: ${(file.contents.length / 1024).toFixed(1)} KB`);
  }
}

await bundle('src/main.jsx', 'depth-carousel.js', 'depth-carousel.css');
await bundle('src/lanyard.jsx', 'profile-lanyard.js', 'lanyard.css');
await bundle('src/entry.jsx', 'entry-cinematic.js', 'entry-cinematic.css');
await bundle('src/home-rays.jsx', 'home-rays.js', 'home-rays.css');

// Preserve existing cache-key prefixes; the final suffix identifies actual bytes.
for (const file of ['index.html','js/lanyard-loader.js']) {
 const target=resolve(output,file);
 const before=await readFile(target,'utf8');
 const after=before.replace(/([\w-]+\.(?:js|css)\?v=)([\w.-]+)/g,(whole,prefix,version)=>{
  const name=prefix.slice(0,-3), hash=cacheKeys.get(name);
  return hash?prefix+version.replace(/-b[0-9a-f]{12}$/,'')+'-b'+hash:whole;
 });
 if(after!==before)await writeFile(target,after);
}
