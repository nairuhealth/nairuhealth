import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { build } from "esbuild";

const PAGE = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    html, body, #root { margin: 0; height: 100%; }
    #stage { display: flex; flex-direction: column; }
    .relative { position: relative; }
    .flex { display: flex; }
    .flex-1 { flex: 1 1 0%; }
    .min-h-0 { min-height: 0; }
    .min-w-0 { min-width: 0; }
    .flex-col { flex-direction: column; }
    .shrink-0 { flex-shrink: 0; }
    .w-full { width: 100%; }
    .items-center { align-items: center; }
    .justify-center { justify-content: center; }
    .absolute { position: absolute; }
    .inset-0 { inset: 0; }
    #nh-modal-root { position: fixed; inset: 0; z-index: 60; pointer-events: none; }
    #nh-modal-root > * { pointer-events: auto; }
  </style>
</head>
<body>
  <div id="root"></div>
  <div id="nh-modal-root"></div>
  <script src="/harness.js"></script>
</body>
</html>`;

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

async function waitFor(check, label) {
  const started = Date.now();
  let last = null;
  while (Date.now() - started < 8000) {
    last = await check();
    if (last) return last;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`${label} timed out: ${JSON.stringify(last)}`);
}

test("a real pointer press across the map breakpoint opens the system detail", async () => {
  const dir = mkdtempSync(join(tmpdir(), "body-map-press-"));
  const outfile = join(dir, "harness.js");
  await build({
    entryPoints: ["src/bodyMapPress.harness.jsx"],
    bundle: true,
    format: "iife",
    platform: "browser",
    outfile,
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"development"' },
  });
  const script = readFileSync(outfile);
  const server = createServer((request, response) => {
    if (request.url === "/harness.js") {
      response.writeHead(200, { "content-type": "text/javascript" });
      response.end(script);
      return;
    }
    response.writeHead(200, { "content-type": "text/html" });
    response.end(PAGE);
  });
  const port = await listen(server);
  const chrome = spawn("google-chrome", [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    `--user-data-dir=${join(dir, "chrome")}`,
    "--remote-debugging-port=9333",
    "about:blank",
  ], { stdio: "ignore" });
  try {
    const version = await waitFor(async () => {
      try {
        return await (await fetch("http://127.0.0.1:9333/json/version")).json();
      } catch {
        return null;
      }
    }, "chrome");
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    let id = 0;
    const pending = new Map();
    ws.addEventListener("message", (event) => {
      const data = JSON.parse(event.data);
      if (data.id && pending.has(data.id)) {
        const { resolve, reject } = pending.get(data.id);
        pending.delete(data.id);
        data.error ? reject(new Error(JSON.stringify(data.error))) : resolve(data.result);
      }
    });
    await new Promise((resolve) => ws.addEventListener("open", resolve));
    const call = (method, params = {}, sessionId) => {
      const msgId = ++id;
      return new Promise((resolve, reject) => {
        pending.set(msgId, { resolve, reject });
        ws.send(JSON.stringify({ id: msgId, sessionId, method, params }));
      });
    };
    const { targetId } = await call("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
    const c = (method, params) => call(method, params, sessionId);
    await c("Page.enable");
    await c("Runtime.enable");
    const evaluate = async (expression) => {
      const result = await c("Runtime.evaluate", { expression, returnByValue: true });
      if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
      return result.result.value;
    };
    await c("Page.navigate", { url: `http://127.0.0.1:${port}/` });
    const place = await waitFor(async () => evaluate(`(() => {
      const button = [...document.querySelectorAll("button")].find((el) => (el.getAttribute("aria-label") || "").startsWith("Vision") && el.closest("svg"));
      if (!button) return null;
      button.scrollIntoView({ block: "center" });
      const box = button.getBoundingClientRect();
      if (box.width < 8 || box.top < 0 || box.bottom > window.innerHeight) return null;
      const x = Math.round(box.x + box.width / 2);
      const y = Math.round(box.y + box.height / 2);
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit.closest("button") !== button) return null;
      return { x, y };
    })()`), "vision label");
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: place.x, y: place.y, button: "left", clickCount: 1 });
    await evaluate("window.__setMapWidth(320)");
    await new Promise((resolve) => setTimeout(resolve, 50));
    const held = await evaluate(`(() => {
      const button = [...document.querySelectorAll("button")].find((el) => (el.getAttribute("aria-label") || "").startsWith("Vision") && el.closest("svg"));
      if (!button) return null;
      const box = button.getBoundingClientRect();
      return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2), scroll: document.querySelector("[data-app-scroll]").scrollTop };
    })()`);
    assert.ok(held, "the pressed Vision label stays mounted across the breakpoint");
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: held.x, y: held.y, button: "left", clickCount: 1 });
    const opened = await waitFor(async () => evaluate(`(() => {
      const dialog = document.querySelector("[role='dialog']");
      if (!dialog) return null;
      return { text: dialog.innerText.slice(0, 40), scroll: document.querySelector("[data-app-scroll]").scrollTop };
    })()`), "system detail");
    assert.match(opened.text, /Vision/);
    assert.equal(opened.scroll, held.scroll);
    ws.close();
  } finally {
    chrome.kill("SIGKILL");
    await new Promise((resolve) => server.close(resolve));
  }
});
