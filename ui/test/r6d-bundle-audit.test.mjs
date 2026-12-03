import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import {
  beginBadgeGrab,
  configureBadgeSimulation,
  createBadgeSimulation,
  createPhysicsParams,
  endBadgeGrab,
  flipBadge,
  stepBadgeSimulation,
  updateBadgeGrabTarget
} from '../src/badge/badge-physics.mjs';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const uiDir = path.resolve(testDir, '..');
const repoRoot = path.resolve(uiDir, '..');

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out.sort();
}

test('D01: ui/src contains zero legacy React Bits source files, _rb payloads, or GSAP imports', () => {
  const compFiles = walkFiles(path.join(uiDir, 'src', 'components')).map(p =>
    path.relative(uiDir, p).replace(/\\/g, '/')
  );
  assert.deepEqual(compFiles, ['src/components/frame-policy.mjs']);
  assert.equal(fs.existsSync(path.join(uiDir, '_rb')), false, 'ui/_rb must stay removed');

  const pkg = JSON.parse(fs.readFileSync(path.join(uiDir, 'package.json'), 'utf8'));
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const key of Object.keys(pkg[field] || {})) {
      assert.equal(key.includes('gsap'), false, `ui/package.json ${field} must not declare ${key}`);
    }
  }
  const lock = JSON.parse(fs.readFileSync(path.join(uiDir, 'package-lock.json'), 'utf8'));
  for (const key of Object.keys(lock.packages || {})) {
    assert.equal(key.toLowerCase().includes('gsap'), false, `ui/package-lock.json must not lock ${key}`);
  }

  const srcFiles = walkFiles(path.join(uiDir, 'src'));
  for (const file of srcFiles) {
    if (!/\.(jsx?|mjs|css)$/.test(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(
      text,
      /from\s+['"](?:gsap|@gsap\/react|@react-bits|react-bits)/,
      `Forbidden external animation import in ${path.relative(repoRoot, file)}`
    );
    assert.doesNotMatch(
      text,
      /from\s+['"]\.\/components\/(?:SplitText|AnimatedContent|PixelTransition|DepthCarousel|OrbitImages|GlassSurface|SoftAurora|LightRays|Lanyard)/,
      `Forbidden legacy component import in ${path.relative(repoRoot, file)}`
    );
  }
});

test('D02 & D05: esbuild metafile proves zero GSAP in all 4 production bundles and lean Three.js tree-shaking', async () => {
  const entries = [
    ['main', path.join(uiDir, 'src/main.jsx')],
    ['lanyard', path.join(uiDir, 'src/lanyard.jsx')],
    ['entry', path.join(uiDir, 'src/entry.jsx')],
    ['home-rays', path.join(uiDir, 'src/home-rays.jsx')]
  ];
  const report = {};
  for (const [name, entry] of entries) {
    const res = await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      minify: true,
      format: 'esm',
      target: ['es2020'],
      platform: 'browser',
      jsx: 'automatic',
      metafile: true,
      write: false,
      outdir: path.join(uiDir, '.meta-audit')
    });
    const jsOut = Object.entries(res.metafile.outputs).find(([k]) => k.endsWith('.js'))[1];
    const gsapInputs = Object.keys(jsOut.inputs).filter(k => k.toLowerCase().includes('gsap'));
    assert.deepEqual(gsapInputs, [], `${name} bundle must contain 0 gsap modules`);

    let threeCoreBytes = 0;
    let threeModuleBytes = 0;
    for (const [input, info] of Object.entries(jsOut.inputs)) {
      const norm = input.replace(/\\/g, '/');
      if (norm.includes('node_modules/three/build/three.core.js')) threeCoreBytes += info.bytesInOutput;
      if (norm.includes('node_modules/three/build/three.module.js')) threeModuleBytes += info.bytesInOutput;
    }
    if (name === 'lanyard') {
      assert.ok(
        jsOut.bytes < 825_000,
        `profile-lanyard.js (${jsOut.bytes} B) regressed past 825 KB tree-shaking ceiling`
      );
      assert.ok(
        threeCoreBytes > 0 && threeCoreBytes < 220_000,
        `three.core.js contribution (${threeCoreBytes} B) exceeded tree-shaken ceiling`
      );
    } else {
      assert.equal(threeCoreBytes + threeModuleBytes, 0, `${name} must not bundle Three.js`);
    }
    report[name] = { bytes: jsOut.bytes, threeCoreBytes, threeModuleBytes, gsapCount: gsapInputs.length };
  }
  assert.ok(report.lanyard.bytes < 825_000);
});

test('D03: 960Hz fixed-substep PBD physics benchmark stays bounded at 60/120/240Hz display steps', () => {
  const sim = createBadgeSimulation();
  const layout = { width: 1.6, height: 2.25, radius: 0.22, hangY: 0.9, slot: { width: 0.3, height: 0.06, y: 0.85 } };
  configureBadgeSimulation(sim, layout, 0.52);
  const physics = createPhysicsParams({ gravity: 1, damping: 0.55, elasticity: 0.55, breeze: 0.25 }, false);

  for (let i = 0; i < 120; i += 1) stepBadgeSimulation(sim, 1 / 120, physics);
  beginBadgeGrab(sim, { x: 0.12, y: 0.1, z: 0 }, 4);
  updateBadgeGrabTarget(sim, { x: 0.24, y: 0.15, z: 0.05 });
  stepBadgeSimulation(sim, 1 / 120, physics);
  endBadgeGrab(sim);

  const summary = [];
  for (const hz of [60, 120, 240]) {
    const dt = 1 / hz;
    const frames = 240;
    flipBadge(sim, null, { x: 0, y: 0, z: 6 });
    let substeps = 0;
    const t0 = performance.now();
    for (let i = 0; i < frames; i += 1) {
      const res = stepBadgeSimulation(sim, dt, physics);
      substeps += res.substeps;
      assert.ok(Number.isFinite(sim.body.position.x) && Number.isFinite(sim.body.position.y));
      assert.ok(Number.isFinite(sim.body.quaternion.w));
    }
    const elapsedMs = performance.now() - t0;
    const avgMs = elapsedMs / frames;
    assert.ok(avgMs < 5, `avg physics step at ${hz}Hz too slow: ${avgMs.toFixed(3)}ms`);
    summary.push({ hz, avgMs: Math.round(avgMs * 10000) / 10000, substeps });
  }
  assert.equal(summary.length, 3);
});
