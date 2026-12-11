// Mini-Headless-Tester über das Chrome DevTools Protocol (ohne npm-Pakete).
// Aufruf: node tools/headless-check.mjs <url> <skript.js> [screenshot.png] [breite]
// Das Skript wird im Seitenkontext als async-Funktionskörper ausgeführt; der Rückgabewert wird ausgegeben.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [url, scriptPath, shotPath, width = "1280"] = process.argv.slice(2);
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), "cdp-"));
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  "--no-first-run", `--window-size=${width},900`, "about:blank"], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(200); }
}
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0; const pending = new Map(); const logs = [];
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === "Runtime.consoleAPICalled") logs.push(`[${msg.params.type}] ` + msg.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
  if (msg.method === "Runtime.exceptionThrown") logs.push("[exception] " + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: +width, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url });
await sleep(2500);
let result = null;
if (scriptPath && scriptPath !== "-") {
  const body = readFileSync(scriptPath, "utf8");
  const r = await send("Runtime.evaluate", { expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true });
  result = r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description ?? r.result;
}
if (shotPath) {
  const m = await send("Page.getLayoutMetrics");
  const h = Math.min(Math.ceil(m.result.cssContentSize.height), 6000);
  await send("Emulation.setDeviceMetricsOverride", { width: +width, height: h, deviceScaleFactor: 1, mobile: false });
  await sleep(400);
  const s = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(shotPath, Buffer.from(s.result.data, "base64"));
}
console.log(JSON.stringify({ result, logs: logs.slice(-40) }, null, 2));
ws.close(); chrome.kill();
process.exit(0);
