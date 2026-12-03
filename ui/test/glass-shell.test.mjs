// Offline contract for the site-wide scene field, glass surfaces and scene dock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const base = new URL('../../src/main/webapp/static/', import.meta.url);
const read = file => readFile(new URL(file, base), 'utf8');
const [indexHtml, appJs, glassCss] = await Promise.all([
  read('index.html'), read('js/app.js'), read('css/glass-shell.css')
]);

test('glass-shell loads last and the scene field plus dock live inside the authenticated shell', () => {
  assert.match(indexHtml, /home-cinematic\.css\?v=home6[^\"]*"><link rel="stylesheet" href="static\/css\/glass-shell\.css\?v=glass\d+"/);
  assert.match(indexHtml, /app\.js\?v=interact35/);
  assert.match(indexHtml, /<script src="static\/js\/app\.js\?v=interact35[^\"]*" defer><\/script>/);
  assert.doesNotMatch(indexHtml, /defer<\/script>/);
  assert.match(indexHtml, /<div class="app-shell" id="shell" hidden>\s*<div class="scene-field" aria-hidden="true">/);
  assert.match(indexHtml, /<span class="scene-frame"><\/span><span class="scene-frame"><\/span><i class="scene-aurora"><\/i><i class="scene-aurora"><\/i><i class="scene-aurora"><\/i><i class="scene-pointer"><\/i>/);
  assert.match(indexHtml, /<div class="scene-dock" role="region" aria-label="背景画面控制">/);
  assert.match(indexHtml, /data-action="scene-shuffle"/);
  assert.match(indexHtml, /data-action="scene-prev"/);
  assert.match(indexHtml, /data-action="scene-next"/);
  assert.match(indexHtml, /data-action="scene-auto"/);
  assert.match(indexHtml, /<section class="popover scene-picker" id="scene-picker" hidden/);
  assert.match(indexHtml, /<div class="scene-picker-grid" id="scene-picker-list"><\/div>/);
});

test('the fixed scene field backs every authenticated route and is hidden on auth', () => {
  assert.match(glassCss, /\.scene-field \{\s*position: fixed;\s*inset: 0;\s*z-index: -1;/);
  assert.match(glassCss, /body\[data-page\]:not\(\[data-page="auth"\]\) \.scene-field \{\s*opacity: 1;\s*visibility: visible;/);
  assert.match(glassCss, /body\[data-page="auth"\] \.scene-field \{ opacity: 0; visibility: hidden; \}/);
  assert.match(glassCss, /body\[data-page\]:not\(\[data-page="auth"\]\) \.light-field \{ display: none; \}/);
  assert.match(glassCss, /\.app-shell \.workspace \{ background-color: transparent; background-image: none; \}/);
  assert.match(glassCss, /\.app-shell \.workspace::before,\s*\.app-shell \.workspace::after \{ display: none; animation: none; \}/);
  assert.match(glassCss, /\.scene-frame\.is-active \{ opacity: 1; \}/);
  assert.match(glassCss, /animation: scene-drift 64s ease-in-out infinite alternate;/);
  assert.match(glassCss, /@keyframes scene-drift \{[\s\S]*?scale\(1\.30\) translate3d\(1\.6%, 1\.4%, 0\)/);
  assert.doesNotMatch(glassCss, /home-art/);
});

test('aurora, pointer light, veil and grain keep the shared field moving', () => {
  assert.match(glassCss, /\.scene-aurora:nth-of-type\(1\)[\s\S]*?animation: scene-aurora-a 27s ease-in-out infinite alternate;/);
  assert.match(glassCss, /\.scene-aurora:nth-of-type\(2\)[\s\S]*?animation: scene-aurora-b 35s ease-in-out infinite alternate;/);
  assert.match(glassCss, /\.scene-aurora:nth-of-type\(3\)[\s\S]*?animation: scene-aurora-c 41s ease-in-out infinite alternate;/);
  assert.match(glassCss, /transform: translate3d\(var\(--scene-pointer-x, 50vw\), var\(--scene-pointer-y, 30vh\), 0\)/);
  assert.match(glassCss, /\.scene-field\.is-lit \.scene-pointer \{ opacity: \.62; \}/);
  assert.match(glassCss, /\.scene-field::after \{[\s\S]*?radial-gradient\(ellipse 130% 92%/);
  assert.match(glassCss, /\.scene-field::before \{[\s\S]*?feTurbulence/);
  assert.match(glassCss, /@keyframes glass-panel-sheen/);
  assert.match(glassCss, /@keyframes glass-card-sheen/);
});

test('the scene dock and thumbnail picker are glass and switchable', () => {
  assert.match(glassCss, /\.scene-dock \{\s*position: fixed;\s*right: clamp\(14px, 2vw, 26px\);\s*bottom: clamp\(14px, 2\.2vh, 24px\);\s*z-index: 60;/);
  assert.match(glassCss, /backdrop-filter: blur\(22px\) saturate\(150%\) brightness\(\.96\);/);
  assert.match(glassCss, /\.scene-dock-button \{[\s\S]*?width: 32px;[\s\S]*?height: 32px;/);
  assert.match(glassCss, /\.scene-auto\.is-off \.scene-auto-dot \{[\s\S]*?animation: none;/);
  assert.match(glassCss, /\.scene-picker \{\s*position: fixed;\s*right: clamp\(14px, 2vw, 26px\);/);
  assert.match(glassCss, /width: min\(440px, calc\(100vw - 28px\)\);/);
  assert.match(glassCss, /grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);/);
  assert.match(glassCss, /\.scene-thumb\.is-current \{[\s\S]*?border-color: rgba\(113, 230, 238, \.78\);/);
  assert.match(glassCss, /@keyframes scene-picker-in/);
  assert.match(glassCss, /@media \(max-width: 430px\) \{\s*\.scene-picker-grid \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/);
});

test('home media headings and the watch sidebar get their own glass', () => {
  assert.match(glassCss, /\.home-experience \.media-section > \.section-heading \{[\s\S]*?backdrop-filter: blur\(12px\) saturate\(140%\) brightness\(\.72\);/);
  assert.match(glassCss, /\.watch-related \{[\s\S]*?backdrop-filter: blur\(16px\) saturate\(145%\) brightness\(\.58\);/);
  assert.match(glassCss, /\.watch-related \.video-card \{[\s\S]*?backdrop-filter: none;/);
  assert.match(glassCss, /\.watch-meta \{ color: rgba\(216, 228, 242, \.84\); \}/);
});

test('bright scenes keep gallery chrome and profile section headings readable', () => {
  assert.match(glassCss, /\.depth-toolbar \{[\s\S]*?background: linear-gradient\(180deg, rgba\(5, 10, 18, \.50\), rgba\(5, 10, 18, \.18\)\);[\s\S]*?text-shadow: 0 1px 8px rgba\(1, 4, 9, \.85\);/);
  assert.match(glassCss, /\.depth-drag-hint \{ text-shadow: 0 1px 10px rgba\(1, 4, 9, \.90\), 0 1px 2px rgba\(1, 4, 9, \.75\); \}/);
  assert.match(glassCss, /body\[data-page="profile"\] \.home-section > \.section-heading \{[\s\S]*?background: linear-gradient\(140deg, rgba\(255, 255, 255, \.045\), transparent 55%\), rgba\(5, 10, 18, \.38\);[\s\S]*?backdrop-filter: blur\(12px\) saturate\(140%\) brightness\(\.72\);/);
});

test('the floating dock leaves the footer copy clear on desktop and mobile', () => {
  assert.match(glassCss, /body\[data-page\]:not\(\[data-page="auth"\]\) \.workspace footer \{ padding-right: 356px; \}/);
  assert.match(glassCss, /align-items: flex-start;\s*min-height: 132px;\s*padding-top: 12px;\s*padding-bottom: 74px;/);
});

test('chrome, galleries, cards and admin surfaces are all translucent glass', () => {
  assert.match(glassCss, /\.topbar \{[\s\S]*?backdrop-filter: blur\(26px\) saturate\(150%\) brightness\(\.84\);/);
  assert.match(glassCss, /\.sidebar \{[\s\S]*?backdrop-filter: blur\(30px\) saturate\(150%\) brightness\(\.82\);/);
  assert.match(glassCss, /\.discovery-filters,\s*\.category-strip \{[\s\S]*?backdrop-filter: blur\(18px\) saturate\(150%\) brightness\(\.72\);/);
  assert.match(glassCss, /\.home-experience \.home-section \{[\s\S]*?blur\(16px\) saturate\(145%\) brightness\(\.68\)/);
  assert.match(glassCss, /\.depth-browser\.is-depth-ready \{[\s\S]*?rgba\(6, 12, 21, \.26\)[\s\S]*?backdrop-filter: blur\(18px\) saturate\(150%\) brightness\(\.62\);/);
  assert.match(glassCss, /\.video-card \{[\s\S]*?rgba\(6, 12, 21, \.30\)[\s\S]*?backdrop-filter: blur\(14px\) saturate\(150%\) brightness\(\.70\);/);
  assert.match(glassCss, /\.sort-controls \{\s*background: rgba\(5, 10, 18, \.40\);/);
  assert.match(glassCss, /\.video-copy p,[\s\S]*?\.depth-count \{\s*color: rgba\(216, 228, 242, \.82\);\s*\}/);
  assert.match(glassCss, /\.resume-section \.resume-feature \{[\s\S]*?backdrop-filter: blur\(16px\) saturate\(148%\) brightness\(\.70\);/);
  assert.match(glassCss, /\.artwork-section \{[\s\S]*?backdrop-filter: blur\(16px\) saturate\(145%\) brightness\(\.68\);/);
  assert.match(glassCss, /\.home-category-panel \{[\s\S]*?backdrop-filter: blur\(18px\) saturate\(145%\) brightness\(\.68\);/);
  assert.match(glassCss, /\.category-card \{[\s\S]*?backdrop-filter: blur\(14px\) saturate\(145%\) brightness\(\.72\);/);
  assert.match(glassCss, /\.categories-page \.category-gallery \{[\s\S]*?backdrop-filter: blur\(18px\) saturate\(145%\) brightness\(\.68\);/);
  assert.match(glassCss, /\.watch-info \{[\s\S]*?backdrop-filter: blur\(16px\) saturate\(145%\) brightness\(\.70\);/);
  assert.match(glassCss, /\.watch-copy > p,\s*\.resume-note \{ color: rgba\(222, 232, 244, \.84\); \}/);
  assert.match(glassCss, /\.playlist-card,\s*\.playlist-rows \{[\s\S]*?backdrop-filter: blur\(14px\) saturate\(145%\) brightness\(\.70\);/);
  assert.match(glassCss, /\.panel,\s*\.stat,\s*\.profile-hero,[\s\S]*?backdrop-filter: blur\(16px\) saturate\(145%\) brightness\(\.70\);/);
  assert.match(glassCss, /\.admin-search \{[\s\S]*?backdrop-filter: blur\(12px\) saturate\(140%\) brightness\(\.74\);/);
  assert.match(glassCss, /\.admin-table th \{[\s\S]*?backdrop-filter: blur\(14px\) saturate\(140%\) brightness\(\.80\);/);
  assert.match(glassCss, /\.player-toolbar \{[\s\S]*?backdrop-filter: blur\(14px\) saturate\(145%\) brightness\(\.72\);/);
  assert.match(glassCss, /\.next-up \{[\s\S]*?backdrop-filter: blur\(22px\) saturate\(150%\) brightness\(\.72\);/);
  assert.match(glassCss, /\.workspace footer \{[\s\S]*?backdrop-filter: blur\(20px\) saturate\(145%\) brightness\(\.78\);/);
});

test('page headers, pagination and playlist status keep their own glass plate', () => {
  assert.match(glassCss, /\.page-heading,\s*\.discover-heading \{[\s\S]*?background-color: rgba\(5, 10, 18, \.40\);[\s\S]*?backdrop-filter: blur\(16px\) saturate\(140%\) brightness\(\.66\);/);
  assert.match(glassCss, /\.page-heading > \*,\s*\.discover-heading > \* \{ position: relative; z-index: 1; \}/);
  assert.match(glassCss, /animation: glass-heading-sheen 16s ease-in-out infinite;/);
  assert.match(glassCss, /@keyframes glass-heading-sheen \{[\s\S]*?background-position: 140% 0, 0 0;[\s\S]*?background-position: -40% 0, 0 0;/);
  assert.match(glassCss, /\.pagination \{[\s\S]*?border-radius: 999px;[\s\S]*?backdrop-filter: blur\(14px\) saturate\(140%\) brightness\(\.70\);/);
  assert.match(glassCss, /\.playlist-sort-status \{[\s\S]*?background: rgba\(5, 10, 18, \.42\);[\s\S]*?backdrop-filter: blur\(12px\) saturate\(140%\) brightness\(\.76\);/);
  assert.match(glassCss, /\.page-heading,\s*\.discover-heading \{ animation: none; \}/);
});

test('home and gallery cards avoid stacking a second backdrop blur', () => {
  assert.match(glassCss, /\.home-experience \.media-section,\s*\.home-experience \.media-section:has\(\.depth-browser\) \{[\s\S]*?backdrop-filter: none;/);
  assert.match(glassCss, /\.home-experience \.video-card,\s*\.depth-browser \.video-card \{\s*backdrop-filter: none;/);
  assert.match(glassCss, /\.home-experience \.resume-section \.resume-feature \{[\s\S]*?backdrop-filter: none;/);
  assert.match(glassCss, /\.home-experience \.home-category-panel \{[\s\S]*?backdrop-filter: none;/);
  assert.match(glassCss, /\.home-experience \.artwork-card \{\s*backdrop-filter: none;/);
});

test('app.js rotates the scene randomly and supports manual shuffle, step and picker', () => {
  assert.match(appJs, /let sceneIndex=-1,sceneFrame=0,sceneTimer=null,sceneStarted=false,sceneSwitch=0,scenePointerFrame=0;/);
  assert.match(appJs, /function sceneRandomIndex\(\)\{[\s\S]*?Math\.floor\(Math\.random\(\)\*\(artworks\.length-1\)\)/);
  assert.match(appJs, /function setScene\(index,\{manual=false,instant=false\}=\{\}\)\{/);
  assert.match(appJs, /function scheduleScene\(\)\{[\s\S]*?22000\+Math\.random\(\)\*10000/);
  assert.match(appJs, /sceneTimer=setTimeout\(\(\)=>\{sceneTimer=null;setScene\(sceneRandomIndex\(\)\);\},22000\+Math\.random\(\)\*10000\);/);
  assert.match(appJs, /function startScene\(route\)\{[\s\S]*?route==='home'\?features\[featureIndex\]\.art:Math\.floor\(Math\.random\(\)\*artworks\.length\)/);
  assert.match(appJs, /setScene\(Number\(button\.dataset\.index\),\{manual:true\}\)/);
  assert.match(appJs, /action==='scene-shuffle'\)\{setScene\(sceneRandomIndex\(\),\{manual:true\}\)/);
  assert.match(appJs, /localStorage\.setItem\('metube-scene-auto',String\(sceneAuto\)\)/);
  assert.match(appJs, /function renderScenePicker\(\)\{[\s\S]*?data-action="scene-select"/);
  assert.match(appJs, /document\.addEventListener\('pointermove',move,\{passive:true\}\)/);
  assert.ok(appJs.includes("field.style.setProperty('--scene-pointer-x'"));
  assert.ok(appJs.includes("field.style.setProperty('--scene-pointer-y'"));
  assert.match(appJs, /document\.body\.dataset\.page=route;startScene\(route\);/);
  assert.match(appJs, /featureCleanup\?\.\(\);stopScene\(\);/);
  assert.doesNotMatch(appJs, /syncHomeArt|home-art/);
});

test('reduced motion and hidden tabs keep the shared scene still', () => {
  assert.match(appJs, /if\(!sceneStarted\|\|!sceneAuto\|\|sceneMotion\.matches\|\|document\.hidden\)return;/);
  assert.match(appJs, /document\.addEventListener\('visibilitychange',scheduleScene\);/);
  assert.match(glassCss, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.scene-frame \{\s*animation: none;\s*transition: none;\s*transform: scale\(1\.24\);/);
  assert.match(glassCss, /\.scene-aurora,\s*\.scene-pointer,/);
  assert.match(glassCss, /\.scene-pointer \{ display: none; \}/);
  assert.match(glassCss, /animation: none !important;\s*opacity: 0 !important;/);
});

test('mobile keeps the dock compact and the picker usable', () => {
  assert.match(glassCss, /@media \(max-width: 700px\) \{[\s\S]*?\.scene-dock-readout \{ display: none; \}/);
  assert.match(glassCss, /\.scene-dock-button \{ width: 34px; height: 34px; \}/);
  assert.match(glassCss, /\.scene-picker \{[\s\S]*?width: calc\(100vw - 24px\);\s*max-height: 58vh;/);
  assert.match(glassCss, /@media \(max-width: 900px\) \{[\s\S]*?blur\(16px\) saturate\(145%\) brightness\(\.64\)/);
  assert.match(glassCss, /@media \(max-width: 600px\) \{[\s\S]*?blur\(10px\) saturate\(135%\)/);
});
