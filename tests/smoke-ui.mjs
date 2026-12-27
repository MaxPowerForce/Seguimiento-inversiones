// Prueba opcional con Chrome instalado. CHROME_PATH permite indicar otro ejecutable.
import { createServer } from "vite";
import { spawn } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const profile = await mkdtemp(join(tmpdir(), "cartera-smoke-"));
const vite = await createServer({ server: { host: "127.0.0.1", port: 0 } });
await vite.listen();
const port = vite.httpServer.address().port;
const browser = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
  ...(process.env.CHROME_NO_SANDBOX === "1" ? ["--no-sandbox"] : []),
  "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let socket;
try {
  const endpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Chrome no inició")), 15000);
    browser.on("error", reject);
    browser.stderr.on("data", (chunk) => {
      const match = chunk.toString().match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
  });
  const origin = endpoint.replace(/^ws:/, "http:").split("/devtools/")[0];
  const page = await (await fetch(origin + "/json/new?about:blank", { method: "PUT" })).json();
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let serial = 0;
  const pending = new Map();
  function command(method, params = {}) {
    const id = ++serial;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  socket.onmessage = async ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const task = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) task.reject(message.error); else task.resolve(message.result);
    } else if (message.method === "Fetch.requestPaused") {
      const { requestId, request } = message.params;
      const url = new URL(request.url);
      const params = url.searchParams;
      const now = Math.floor(Date.now() / 1000);
      const bars = Array.from({ length: 60 }, (_, i) => ({ t: now - (60 - i) * 86400, o: 100 + i, h: 103 + i, l: 99 + i, c: 102 + i }));
      const body = params.get("type") === "kticker"
        ? { quotes: Object.fromEntries((params.get("pairs") || "").split(",").map((p) => [p, { p: p === "EURUSD" ? 1.1 : 100, open: 99 }])) }
        : { bars, meta: { price: 161, prev: 160 } };
      await command("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "application/json" }],
        body: Buffer.from(JSON.stringify(body)).toString("base64") });
    }
  };
  await command("Page.enable");
  await command("Runtime.enable");
  await command("Fetch.enable", { patterns: [{ urlPattern: "*/api/asset*" }] });
  await command("Page.navigate", { url: "http://127.0.0.1:" + port + "/" });
  async function evaluate(expression) {
    const result = await command("Runtime.evaluate", { expression, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  }
  async function until(expression) {
    for (let i = 0; i < 80; i++) {
      if (await evaluate("Boolean(" + expression + ")")) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("Tiempo agotado: " + expression);
  }
  await until("document.querySelector('.price b')?.textContent.includes('EUR')");
  await evaluate("Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'Añadir activo').click()");
  await until("document.querySelector('dialog[open] .catalog')");
  await evaluate("const input = document.querySelector('dialog[open] .search'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Solana'); input.dispatchEvent(new Event('input', {bubbles:true}))");
  await until("document.querySelector('dialog[open] .catalog li')?.textContent.includes('Solana')");
  await evaluate("document.querySelector('dialog[open] .catalog li button').click(); document.querySelector('dialog[open] .dlghead button').click()");
  await until("document.querySelector('.watch')?.textContent.includes('Solana')");
  assert.ok(await evaluate("document.querySelectorAll('.watch .row').length > 8"));
  await evaluate("Array.from(document.querySelectorAll('.seg button')).find(b => b.textContent === '1D').click(); Array.from(document.querySelectorAll('.seg button')).find(b => b.textContent === 'USD').click()");
  await until("document.querySelector('.price b')?.textContent.includes('USD')");
  await evaluate("document.querySelector('[aria-label=\"Avisos de Solana\"]').click()");
  await until("document.querySelector('dialog[open] .alform')");
  await evaluate("const field = document.querySelector('.alform input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, '200'); field.dispatchEvent(new Event('input', {bubbles:true}))");
  await evaluate("document.querySelector('.alform button').click()");
  await until("document.querySelector('.alert-list li')?.textContent.includes('Activo')");
  console.log("Interfaz verificada con cotizaciones simuladas.");
} finally {
  socket?.close();
  browser.kill();
  await vite.close();
}
