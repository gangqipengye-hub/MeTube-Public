/* Minimal CDP client for MeTube integration checks. Node 22+, no dependencies.
 * Drives a headless Edge against any MeTube instance (dev server or packaged exe). */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
export const TASKKILL = 'C:\\Windows\\System32\\taskkill.exe';
export const POWERSHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const mark = text => console.log(new Date().toISOString().slice(11, 19), text);

export function ps(script) {
  const r = spawnSync(POWERSHELL, ['-NoProfile', '-Command', script], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  return (r.stdout || '').trim();
}

export function killTree(pid, force = true) {
  const args = ['/PID', String(pid), '/T'];
  if (force) args.push('/F');
  const r = spawnSync(TASKKILL, args, { encoding: 'utf8' });
  return ((r.stdout || '') + (r.stderr || '')).trim();
}

export function killEdgeProfile(profile) {
  const escaped = profile.replace(/'/g, "''");
  ps(`Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*${escaped}*' } | ForEach-Object { & '${TASKKILL}' /PID $_.ProcessId /T /F | Out-Null }`);
}

export async function launchEdge(profile, port = 9224) {
  fs.mkdirSync(profile, { recursive: true });
  const child = spawn(EDGE, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion,WebContentsOcclusion', '--window-size=1440,900', 'about:blank'
  ], { stdio: 'ignore' });
  let target = null;
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find(t => t.type === 'page');
      if (target) break;
    } catch { /* retry */ }
  }
  if (!target) { try { child.kill(); } catch {} throw new Error('no CDP page target'); }
  return { child, target, profile };
}

export class Cdp {
  constructor(ws) { this.ws = ws; this.pending = new Map(); this.nextId = 0; this.handlers = {}; }

  on(method, handler) { (this.handlers[method] ||= []).push(handler); }

  static async attach(port = 9224) {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const target = list.find(t => t.type === 'page');
    if (!target) throw new Error('no CDP page target on ' + port);
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const client = new Cdp(ws);
    ws.onmessage = event => {
      const m = JSON.parse(event.data);
      if (!m.id) {
        const handlers = client.handlers[m.method];
        if (m.method && handlers) handlers.forEach(fn => fn(m.params));
        return;
      }
      if (!client.pending.has(m.id)) return;
      const { res, rej } = client.pending.get(m.id);
      client.pending.delete(m.id);
      m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
    };
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('DOM.enable');
    return client;
  }

  send(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1200));
    return r.result ? r.result.value : undefined;
  }

  async evaluateAwait(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1200));
    return r.result ? r.result.value : undefined;
  }

  async awaitValue(expression, timeout = 20000, label = expression) {
    const start = Date.now();
    for (;;) {
      const v = await this.evaluate(expression);
      if (v) return v;
      if (Date.now() - start > timeout) throw new Error('timeout waiting: ' + label);
      await sleep(400);
    }
  }

  // Page.reload acknowledges before the old document is necessarily gone.
  async reloadFresh(timeout = 30000) {
    const marker = '__metubeCdpReloadSentinel';
    const key = JSON.stringify(marker);
    if (!await this.evaluate(`(window[${key}]=true, Object.hasOwn(window,${key}))`)) {
      throw new Error('could not mark the old document before reload');
    }
    await this.send('Page.reload', { ignoreCache: true });
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      try {
        if (await this.evaluate(`!Object.hasOwn(window,${key}) && document.readyState !== 'loading'`)) return;
      } catch (error) {
        // Only the expected CDP context transition is retryable; real errors fail.
        if (!/Cannot find context with specified id|Execution context was destroyed|Cannot find default execution context/i.test(error.message)) throw error;
      }
      await sleep(100);
    }
    throw new Error('timeout waiting: fresh document after Page.reload');
  }

  async navigate(url) { await this.send('Page.navigate', { url }); }

  async shot(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const r = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    mark('screenshot: ' + file + ' ' + fs.statSync(file).size + ' B');
  }

  async setViewport(width, height) {
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  }

  async fps() {
    return this.evaluateAwait(`new Promise(resolve => { let n = 0; const start = performance.now();
      function tick() { n++; const ms = performance.now() - start;
        if (ms >= 5000) resolve({ frames: n, ms: Math.round(ms), fps: Math.round(n / ms * 100000) / 100 });
        else requestAnimationFrame(tick); }
      requestAnimationFrame(tick); })`);
  }

  async uploadFile(selector, filePath) {
    const doc = await this.send('DOM.getDocument', { depth: -1 });
    const node = await this.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector });
    if (!node.nodeId) throw new Error('file input not found: ' + selector);
    await this.send('DOM.setFileInputFiles', { files: [filePath], nodeId: node.nodeId });
    await this.evaluate(`document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new Event('change', { bubbles: true })); 'dispatched'`);
  }

  async fill(selector, value) {
    return this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return 'missing ' + ${JSON.stringify(selector)};
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return 'filled';
    })()`);
  }

  async click(selector) {
    return this.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return 'missing ' + ${JSON.stringify(selector)}; el.click(); return 'clicked'; })()`);
  }

  async api(pathname) {
    return this.evaluate(`(() => { const xhr = new XMLHttpRequest(); xhr.open('GET', ${JSON.stringify(pathname)}, false); xhr.send(null);
      return { status: xhr.status, body: xhr.responseText.slice(0, 30000) }; })()`);
  }

  async loggedIn() {
    return this.evaluate(`!!document.querySelector('#shell') && !document.querySelector('#shell').hidden`);
  }

  async #openAuth(mode) {
    await this.awaitValue(`(document.querySelector('#auth-page') && !document.querySelector('#auth-page').hidden) || (document.querySelector('#shell') && !document.querySelector('#shell').hidden)`, 60000, 'entry ready');
    if (await this.loggedIn()) return false;
    const opened = await this.evaluate(`(() => {
      const panel = document.querySelector('#entry-panel');
      if (panel && !panel.hidden) return 'open';
      const button = document.querySelector('[data-entry-open="${mode}"]') || document.querySelector('[data-entry-open]');
      if (button) { button.click(); return 'clicked'; }
      return 'no-button';
    })()`);
    await sleep(700);
    // The first-run register button says 创建账号并开始使用, not 注册.
    await this.awaitValue("!document.querySelector('#entry-panel')?.hidden || !document.querySelector('#shell')?.hidden",10000,'auth drawer ready');
    if(await this.loggedIn())return false;
    const wantRegister = mode === 'register';
    const isRegister = await this.evaluate("document.querySelector('#auth-form input[name=password]').autocomplete==='new-password'");
    if (wantRegister !== isRegister) {
      await this.click('#auth-toggle');
      await this.awaitValue("document.querySelector('#auth-form input[name=password]').autocomplete==="+JSON.stringify(wantRegister?'new-password':'current-password'),5000,'requested auth form mode');
    }
    return opened;
  }

  async login(username, password) {
    await this.#openAuth('login');
    if (await this.loggedIn()) return 'already-logged-in';
    await this.fill('#auth-form input[name="username"]', username);
    await this.fill('#auth-form input[name="password"]', password);
    await this.click('#auth-submit');
    try {
      await this.awaitValue(`!!document.querySelector('#shell') && !document.querySelector('#shell').hidden`, 30000, 'login shell');
    } catch (error) {
      const debug = await this.evaluate(`(() => ({ title: document.title, authError: (document.querySelector('#auth-error') || {}).textContent || null, hash: location.hash }))()`).catch(() => null);
      throw new Error('login did not reach app shell: ' + JSON.stringify(debug));
    }
    await sleep(1500);
    return 'logged-in';
  }

  async register(username, password) {
    await this.#openAuth('register');
    if (await this.loggedIn()) return 'already-logged-in';
    await this.fill('#auth-form input[name="username"]', username);
    await this.fill('#auth-form input[name="password"]', password);
    await this.click('#auth-submit');
    try {
      await this.awaitValue(`!!document.querySelector('#shell') && !document.querySelector('#shell').hidden`, 30000, 'register shell');
    } catch {
      // Report only UI state and browser validity, never credentials or response bodies.
      const debug=await this.evaluate(`(()=>({mode:document.querySelector('#auth-form input[name=password]')?.autocomplete,panelOpen:!document.querySelector('#entry-panel')?.hidden,valid:document.querySelector('#auth-form')?.checkValidity(),error:(document.querySelector('#auth-error')?.textContent||'').slice(0,160)}))()`).catch(()=>null);
      throw new Error('register did not reach app shell: '+JSON.stringify(debug));
    }
    await sleep(1500);
    return 'registered';
  }

  async logout() {
    return this.evaluateAwait(`(async () => {
      const me = await fetch('/yingku/api/auth/me').then(r => r.json());
      const response = await fetch('/yingku/api/auth/logout', { method: 'POST', headers: { 'X-CSRF-TOKEN': me.csrf } });
      return 'logout ' + response.status;
    })()`);
  }

  close() { try { this.ws.close(); } catch {} }
}
