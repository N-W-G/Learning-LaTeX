// Prüft alle LaTeX-Aufgaben der gebauten Seite (_site) im Headless-Chrome:
// jede Musterlösung muss ihre Checks bestehen, der Startcode darf es nicht.
// Aufruf (nach `quarto render`):  node tools/check_solutions.mjs [nur-diese-seite.html]
// Chrome-Pfad über die Umgebungsvariable CHROME überschreibbar. Keine npm-Pakete nötig (Node >= 22).
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, resolve } from 'node:path';

const SITE = resolve('_site');
const only = process.argv[2];
const CHROME = process.env.CHROME || (process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2', '.png': 'image/png' };

// --- kleiner statischer Server für _site
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let f = join(SITE, p);
  if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
  if (!f.startsWith(SITE) || !existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' });
  res.end(readFileSync(f));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

// --- Seiten mit Aufgaben aus course.json
const course = JSON.parse(readFileSync(join(SITE, 'course.json'), 'utf8'));
const pages = [...course.modules, ...course.practice].flatMap(g => g.pages)
  .filter(p => p.exercises.length && (!only || p.path.endsWith(only)));

// --- Chrome über das DevTools-Protokoll steuern
const port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'lx-'))}`,
  '--no-first-run', '--no-sandbox', '--window-size=1400,900', 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 60 && !targets; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch { await sleep(250); } }
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let id = 0; const pending = new Map(); const errors = [];
ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
});
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Page.enable');

let failed = 0, total = 0;
for (const page of pages) {
  errors.length = 0;
  console.log(`– ${page.path}`);
  await send('Page.navigate', { url: base + page.path });
  await sleep(1500);
  const r = await send('Runtime.evaluate', {
    expression: `Promise.race([(async () => { for (let i = 0; i < 120 && !window.lpLatexReady; i++) await new Promise(r => setTimeout(r, 250)); await window.lpLatexReady; return await window.lpLatexSelfTest(); })(), new Promise((_, rej) => setTimeout(() => rej(new Error('Zeitüberschreitung (180 s)')), 180000))])`,
    awaitPromise: true, returnByValue: true, timeout: 240000,
  });
  const report = r.result?.result?.value;
  if (!Array.isArray(report)) { console.log(`✗ ${page.path}: Selbsttest lief nicht (${r.result?.exceptionDetails?.exception?.description || 'keine Antwort'})`); failed++; continue; }
  for (const ex of report) {
    total++;
    if (ex.ok) console.log(`  ✓ ${ex.id}`);
    else { failed++; console.log(`  ✗ ${ex.id} (${page.path}): ${ex.problems.join(' | ')}`); }
  }
  if (errors.length) console.log(`  ! JS-Fehler auf ${page.path}: ${errors.join(' | ')}`);
}
console.log(`\n${total} Aufgaben geprüft, ${failed} Fehler.`);
ws.close(); chrome.kill(); server.close();
process.exit(failed ? 1 : 0);
