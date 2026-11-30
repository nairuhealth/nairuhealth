import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { build } from "esbuild";
import autoprefixer from "autoprefixer";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import { SYSTEM_DEFS } from "./bodyMapHit.js";

const appScroll = readFileSync(new URL("./index.css", import.meta.url), "utf8").match(/\.nh-app-scroll \{[^}]+\}/)[0];

function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"];
  for (const name of names) {
    const found = spawnSync("which", [name], { encoding: "utf8" });
    if (found.status === 0 && found.stdout.trim()) return found.stdout.trim();
  }
  return null;
}

const chromeBin = findChrome();

export function chromeLaunchArgs(profile, env = process.env) {
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--window-size=1280,900",
    `--user-data-dir=${profile}`,
    "--remote-debugging-port=0",
    "about:blank",
  ];
  if (env.CHROME_NO_SANDBOX === "1") args.splice(2, 0, "--no-sandbox");
  return args;
}

function stopChrome(chrome) {
  if (!chrome || chrome.pid == null) return Promise.resolve();
  if (chrome.exitCode != null || chrome.signalCode != null) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => resolve();
    chrome.once("exit", finish);
    try {
      process.kill(-chrome.pid, "SIGKILL");
    } catch {
      try { chrome.kill("SIGKILL"); } catch { finish(); }
    }
  });
}

test("chrome keeps its sandbox unless the run opts out", () => {
  const sandboxed = chromeLaunchArgs("/tmp/profile", {});
  assert.equal(sandboxed.includes("--no-sandbox"), false);
  assert.ok(sandboxed.includes("--window-size=1280,900"));
  const isolated = chromeLaunchArgs("/tmp/profile", { CHROME_NO_SANDBOX: "1" });
  assert.ok(isolated.includes("--no-sandbox"));
});

test("chrome cleanup returns when the browser never starts or has already exited", async () => {
  await stopChrome(null);
  await stopChrome(new EventEmitter());
  const exited = new EventEmitter();
  exited.pid = 424242;
  exited.exitCode = 1;
  await stopChrome(exited);
});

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
    #nh-modal-root .items-end { align-items: flex-end; }
    #nh-modal-root .overflow-hidden { overflow: hidden; }
    .h-full { height: 100%; }
    .overflow-y-auto { overflow-y: auto; }
    ${appScroll}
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

function appBrowserPage() {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
    <title>nairuHealth</title>
    <link rel="stylesheet" href="/index.css" />
  </head>
  <body>
    <div id="root"></div>
    <script src="/harness.js"></script>
  </body>
</html>`;
}

let compiledStylesheet = null;

async function productionStylesheet() {
  if (compiledStylesheet) return compiledStylesheet;
  const source = readFileSync(new URL("./index.css", import.meta.url), "utf8");
  const result = await postcss([
    tailwindcss({ config: join(process.cwd(), "tailwind.config.js") }),
    autoprefixer(),
  ]).process(source, { from: join(process.cwd(), "src/index.css") });
  compiledStylesheet = result.css;
  return compiledStylesheet;
}

function serveApp(request, response, script, css) {
  if (request.url === "/harness.js") {
    response.writeHead(200, { "content-type": "text/javascript" });
    response.end(script);
    return;
  }
  if (request.url === "/index.css") {
    response.writeHead(200, { "content-type": "text/css" });
    response.end(css);
    return;
  }
  response.writeHead(200, { "content-type": "text/html" });
  response.end(appBrowserPage());
}

function applyAppViewport(session, width, height) {
  return session("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
}

test("App browser cases use the production shell and App modal root", async () => {
  const page = appBrowserPage();
  assert.equal(page.includes('href="/index.css"'), true);
  assert.equal(page.includes('id="nh-modal-root"'), false);
  assert.equal(/position:\s*fixed/.test(page), false);
  const sheet = await productionStylesheet();
  assert.equal(sheet.includes(".nh-shell"), true);
  assert.equal(sheet.includes(".nh-wide-shell"), true);
  assert.equal(sheet.includes(".nh-app-scroll"), true);
  assert.equal(sheet.includes(".nh-modal-card"), true);
  const source = readFileSync(new URL("./bodyMapPress.browser.test.mjs", import.meta.url), "utf8");
  const parts = source.split("import App from").slice(1);
  assert.equal(parts.length >= 4, true);
  for (const part of parts) {
    const body = part.split("\ntest(")[0];
    assert.equal(body.includes("serveApp("), true);
    assert.equal(body.includes("applyAppViewport("), true);
    assert.equal(/style\.height\s*=[^=]/.test(body), false);
  }
});

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

async function waitFor(check, label) {
  const budgetMs = 8000;
  const started = Date.now();
  let last = null;
  while (Date.now() - started < budgetMs) {
    const remainingMs = Math.max(0, budgetMs - (Date.now() - started));
    last = await check(remainingMs);
    if (last) return last;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`${label} timed out: ${JSON.stringify(last)}`);
}

test("a real pointer press across the map breakpoint opens the system detail", { skip: chromeBin ? false : "optional real-browser check; set CHROME_PATH or install Chrome and run npm run test:browser" }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "body-map-press-"));
  let server = null;
  let chrome = null;
  let ws = null;
  try {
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
  server = createServer((request, response) => {
    if (request.url === "/harness.js") {
      response.writeHead(200, { "content-type": "text/javascript" });
      response.end(script);
      return;
    }
    response.writeHead(200, { "content-type": "text/html" });
    response.end(PAGE);
  });
  const port = await listen(server);
  const profile = join(dir, "chrome");
  let spawnError = null;
  chrome = spawn(chromeBin, chromeLaunchArgs(profile), { detached: true, stdio: "ignore" });
  chrome.on("error", (error) => { spawnError = error; });
  const debugPort = await waitFor(async () => {
    if (spawnError) throw spawnError;
    try {
      const active = readFileSync(join(profile, "DevToolsActivePort"), "utf8");
      const assigned = Number(active.split("\n")[0]);
      return Number.isInteger(assigned) && assigned > 0 ? assigned : null;
    } catch {
      return null;
    }
  }, "devtools port");
    const version = await waitFor(async (remainingMs) => {
      if (spawnError) throw spawnError;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.max(1, remainingMs));
      try {
        const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`, { signal: controller.signal });
        return await response.json();
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    }, "chrome");
    ws = new WebSocket(version.webSocketDebuggerUrl);
    let id = 0;
    const pending = new Map();
    const failPending = (error) => {
      for (const { reject } of pending.values()) reject(error);
      pending.clear();
    };
    ws.addEventListener("message", (event) => {
      const data = JSON.parse(event.data);
      if (data.id && pending.has(data.id)) {
        const { resolve, reject } = pending.get(data.id);
        pending.delete(data.id);
        data.error ? reject(new Error(JSON.stringify(data.error))) : resolve(data.result);
      }
    });
    ws.addEventListener("error", () => failPending(new Error("debugger socket error")));
    ws.addEventListener("close", () => failPending(new Error("debugger socket closed")));
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("debugger socket timed out")), 4000);
      ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("debugger socket failed")); }, { once: true });
    });
    const call = (method, params = {}, sessionId) => {
      const msgId = ++id;
      return new Promise((resolve, reject) => {
        if (ws.readyState !== WebSocket.OPEN) {
          reject(new Error("debugger socket is not open"));
          return;
        }
        const timer = setTimeout(() => {
          pending.delete(msgId);
          reject(new Error(`debugger command timed out: ${method}`));
        }, 4000);
        pending.set(msgId, {
          resolve: (value) => { clearTimeout(timer); resolve(value); },
          reject: (error) => { clearTimeout(timer); reject(error); },
        });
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
      const scroller = document.querySelector("[data-app-scroll]");
      button.scrollIntoView({ block: "center" });
      if (scroller.scrollTop < 40) scroller.scrollTop = 120;
      const box = button.getBoundingClientRect();
      if (box.width < 8 || box.top < 0 || box.bottom > window.innerHeight) return null;
      const x = Math.round(box.x + box.width / 2);
      const y = Math.round(box.y + box.height / 2);
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit.closest("button") !== button) return null;
      if (!(scroller.scrollTop > 0)) return null;
      return { x, y, scroll: scroller.scrollTop };
    })()`), "vision label");
    assert.ok(place.scroll > 0, "the member page starts scrolled");
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: place.x, y: place.y, button: "left", clickCount: 1 });
    await evaluate("window.__setMapWidth(320)");
    await new Promise((resolve) => setTimeout(resolve, 50));
    const held = await evaluate(`(() => {
      const button = [...document.querySelectorAll("button")].find((el) => (el.getAttribute("aria-label") || "").startsWith("Vision") && el.closest("svg"));
      if (!button) return null;
      const box = button.getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, scroll: document.querySelector("[data-app-scroll]").scrollTop };
    })()`);
    assert.ok(held, "the pressed Vision label stays mounted across the breakpoint");
    const missed = place.x < held.left || place.x > held.right || place.y < held.top || place.y > held.bottom;
    assert.ok(missed, "the stationary pointer is no longer over the moved label");
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: place.x, y: place.y, button: "left", clickCount: 1 });
    const opened = await waitFor(async () => evaluate(`(() => {
      const dialog = document.querySelector("[role='dialog']");
      if (!dialog) return null;
      return { text: dialog.innerText.slice(0, 40), scroll: document.querySelector("[data-app-scroll]").scrollTop };
    })()`), "system detail");
    assert.match(opened.text, /Vision/);
    assert.equal(opened.scroll, place.scroll);
    await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    await waitFor(async () => evaluate(`document.querySelector("[role='dialog']") ? null : true`), "dialog closed");
    await evaluate("window.__setMapWidth(320)");
    const compact = await waitFor(async () => evaluate(`(() => {
      const label = document.querySelector('g[data-system-key="vision"]');
      if (!label) return null;
      label.scrollIntoView({ block: "center" });
      const box = label.getBoundingClientRect();
      if (box.width < 8) return null;
      const x = Math.round(box.x + box.width / 2);
      const y = Math.round(box.y + box.height / 2);
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit.closest('g[data-system-key="vision"]') !== label) return null;
      return { x, y };
    })()`), "compact vision label");
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: compact.x, y: compact.y, button: "left", clickCount: 1 });
    await evaluate("window.__setMapWidth(200)");
    await new Promise((resolve) => setTimeout(resolve, 50));
    const moved = await evaluate(`(() => {
      const label = document.querySelector('g[data-system-key="vision"]');
      if (!label) return null;
      const box = label.getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    })()`);
    assert.ok(moved, "the compact Vision label stays mounted");
    const compactMissed = compact.x < moved.left || compact.x > moved.right || compact.y < moved.top || compact.y > moved.bottom;
    assert.ok(compactMissed, "the stationary pointer is no longer over the compact label");
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: compact.x, y: compact.y, button: "left", clickCount: 1 });
    const compactOpened = await waitFor(async () => evaluate(`(() => {
      const dialog = document.querySelector("[role='dialog']");
      return dialog ? dialog.innerText.slice(0, 40) : null;
    })()`), "compact system detail");
    assert.match(compactOpened, /Vision/);
    await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    await waitFor(async () => evaluate(`document.querySelector("[role='dialog']") ? null : true`), "dialog closed before drag");
    await evaluate("window.__setMapWidth(320)");
    const dragFrom = await waitFor(async () => evaluate(`(() => {
      const label = document.querySelector('g[data-system-key="vision"]');
      if (!label) return null;
      label.scrollIntoView({ block: "center" });
      const box = label.getBoundingClientRect();
      if (box.width < 8) return null;
      const x = Math.round(box.x + box.width / 2);
      const y = Math.round(box.y + box.height / 2);
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit.closest('g[data-system-key="vision"]') !== label) return null;
      return { x, y, left: box.left, top: box.top };
    })()`), "compact label before drag");
    const releaseX = dragFrom.x + 90;
    const releaseY = dragFrom.y;
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: dragFrom.x, y: dragFrom.y, button: "left", clickCount: 1 });
    await c("Input.dispatchMouseEvent", { type: "mouseMoved", x: releaseX, y: releaseY, button: "left" });
    await evaluate("window.__setMapWidth(220)");
    await new Promise((resolve) => setTimeout(resolve, 50));
    const dragged = await evaluate(`(() => {
      const label = document.querySelector('g[data-system-key="vision"]');
      if (!label) return null;
      const box = label.getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    })()`);
    assert.ok(dragged, "the dragged compact label stays mounted");
    assert.ok(Math.abs(dragged.left - dragFrom.left) > 1, "the label moves during the drag");
    assert.ok(releaseX < dragged.left || releaseX > dragged.right || releaseY < dragged.top || releaseY > dragged.bottom);
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: releaseX, y: releaseY, button: "left", clickCount: 1 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const afterDrag = await evaluate(`document.querySelector("[role='dialog']") ? "open" : "closed"`);
    assert.equal(afterDrag, "closed", "dragging off a moving label does not open it");
    await evaluate("window.__setMapWidth(520)");
    const wide = await waitFor(async () => evaluate(`(() => {
      const button = [...document.querySelectorAll("button")].find((el) => el.closest("svg") && el.getAttribute("data-system-key"));
      if (!button) return null;
      button.scrollIntoView({ block: "center" });
      const box = button.getBoundingClientRect();
      const x = Math.round(box.left + 4);
      const y = Math.round(box.top + box.height / 2);
      if (box.width < 8 || x > 280) return null;
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit.closest("button") !== button) return null;
      return { x, y, key: button.getAttribute("data-system-key") };
    })()`), "wide label whose press can stay inside the page");
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: wide.x, y: wide.y, button: "left", clickCount: 1 });
    await evaluate("window.__setMapWidth(320)");
    await new Promise((resolve) => setTimeout(resolve, 50));
    const inside = await evaluate(`(() => {
      const scroller = document.querySelector("[data-app-scroll]");
      const button = document.querySelector('button[data-system-key="${wide.key}"]');
      if (!scroller || !button) return null;
      const view = scroller.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      const x = ${wide.x};
      const y = ${wide.y};
      const outsideLabel = x < box.left || x > box.right || y < box.top || y > box.bottom;
      const insideScroller = x >= view.left && x <= view.right && y >= view.top && y <= view.bottom;
      return { outsideLabel, insideScroller };
    })()`);
    assert.ok(inside && inside.outsideLabel && inside.insideScroller, "the stationary release stays in the page and off the moved label");
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: wide.x, y: wide.y, button: "left", clickCount: 1 });
    const insideOpened = await waitFor(async () => evaluate(`(() => {
      const dialog = document.querySelector("[role='dialog']");
      return dialog ? dialog.getAttribute("aria-label") : null;
    })()`), "system detail from a release inside the page");
    const pressed = SYSTEM_DEFS.find((system) => system.key === wide.key);
    assert.ok(pressed, "the pressed label names a body system");
    assert.equal(insideOpened, `${pressed.label} for Appa`);
    await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    await waitFor(async () => evaluate(`document.querySelector("[role='dialog']") ? null : true`), "dialog closed before drag back");
    await evaluate("window.__setMapWidth(520)");
    const back = await waitFor(async () => evaluate(`(() => {
      const button = [...document.querySelectorAll("button")].find((el) => (el.getAttribute("aria-label") || "").startsWith("Vision") && el.closest("svg"));
      if (!button) return null;
      const box = button.getBoundingClientRect();
      if (box.width < 8) return null;
      const x = Math.round(box.x + box.width / 2);
      const y = Math.round(box.y + box.height / 2);
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit.closest("button") !== button) return null;
      return { x, y, right: box.right };
    })()`), "wide vision label before drag back");
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: back.x, y: back.y, button: "left", clickCount: 1 });
    await c("Input.dispatchMouseEvent", { type: "mouseMoved", x: Math.round(back.right + 12), y: back.y, button: "left" });
    await c("Input.dispatchMouseEvent", { type: "mouseMoved", x: back.x, y: back.y, button: "left" });
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: back.x, y: back.y, button: "left", clickCount: 1 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const afterReturn = await evaluate(`document.querySelector("[role='dialog']") ? "open" : "closed"`);
    assert.equal(afterReturn, "closed", "dragging off a label and back does not open it");
    const edge = await waitFor(async () => evaluate(`(() => {
      const button = [...document.querySelectorAll("button")].find((el) => (el.getAttribute("aria-label") || "").startsWith("Vision") && el.closest("svg"));
      if (!button) return null;
      const box = button.getBoundingClientRect();
      if (box.width < 16) return null;
      const x = Math.round(box.right - 2);
      const y = Math.round(box.y + box.height / 2);
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit.closest("button") !== button) return null;
      return { x, y, right: box.right };
    })()`), "vision label edge");
    const outsideX = Math.round(edge.right + 4);
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: edge.x, y: edge.y, button: "left", clickCount: 1 });
    await c("Input.dispatchMouseEvent", { type: "mouseMoved", x: outsideX, y: edge.y, button: "left" });
    await c("Input.dispatchMouseEvent", { type: "mouseMoved", x: edge.x, y: edge.y, button: "left" });
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: edge.x, y: edge.y, button: "left", clickCount: 1 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const afterEdge = await evaluate(`document.querySelector("[role='dialog']") ? "open" : "closed"`);
    assert.equal(afterEdge, "closed", "leaving a label by a few pixels and returning does not open it");
    const inner = await waitFor(async () => evaluate(`(() => {
      const button = [...document.querySelectorAll("button")].find((el) => (el.getAttribute("aria-label") || "").startsWith("Vision") && el.closest("svg"));
      if (!button) return null;
      const box = button.getBoundingClientRect();
      if (box.width < 16) return null;
      const x = Math.round(box.left + 3);
      const y = Math.round(box.top + box.height / 2);
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit.closest("button") !== button) return null;
      let connector = null;
      for (let dx = 1; dx <= 24; dx += 1) {
        const probeX = Math.round(box.left - dx);
        const probe = document.elementFromPoint(probeX, y);
        const line = probe && probe.closest("line[data-connector-key]");
        if (line) {
          connector = { x: probeX, y, key: line.getAttribute("data-connector-key") };
          break;
        }
      }
      if (!connector) return null;
      return { x, y, connector };
    })()`), "vision label's connector-facing edge");
    assert.equal(inner.connector.key, "vision");
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: inner.x, y: inner.y, button: "left", clickCount: 1 });
    await c("Input.dispatchMouseEvent", { type: "mouseMoved", x: inner.connector.x, y: inner.connector.y, button: "left" });
    const overConnector = await evaluate(`(() => {
      const hit = document.elementFromPoint(${inner.connector.x}, ${inner.connector.y});
      const line = hit && hit.closest("line[data-connector-key]");
      return line ? line.getAttribute("data-connector-key") : null;
    })()`);
    assert.equal(overConnector, "vision", "the pointer leaves the label onto its connector");
    await c("Input.dispatchMouseEvent", { type: "mouseMoved", x: inner.x, y: inner.y, button: "left" });
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: inner.x, y: inner.y, button: "left", clickCount: 1 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const afterInner = await evaluate(`document.querySelector("[role='dialog']") ? "open" : "closed"`);
    assert.equal(afterInner, "closed", "dragging onto the connector and back does not open the label");
    const liver = await waitFor(async () => evaluate(`(() => {
      const line = document.querySelector('line[data-connector-key="liver"]');
      const svg = line && line.ownerSVGElement;
      if (!svg) return null;
      svg.scrollIntoView({ block: "center" });
      const point = svg.createSVGPoint();
      point.x = 298;
      point.y = 207.5;
      const screen = point.matrixTransform(svg.getScreenCTM());
      if (!screen) return null;
      const x = Math.round(screen.x);
      const y = Math.round(screen.y);
      const hit = document.elementFromPoint(x, y);
      const target = hit && hit.closest("line[data-connector-key]");
      if (!target) return null;
      return { x, y, key: target.getAttribute("data-connector-key") };
    })()`), "liver connector cap");
    assert.equal(liver.key, "liver");
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: liver.x, y: liver.y, button: "left", clickCount: 1 });
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: liver.x, y: liver.y, button: "left", clickCount: 1 });
    const liverOpened = await waitFor(async () => evaluate(`(() => {
      const dialog = document.querySelector("[role='dialog']");
      return dialog ? dialog.getAttribute("aria-label") : null;
    })()`), "liver detail from the connector cap");
    assert.match(liverOpened, /Liver/);
    await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    await waitFor(async () => evaluate(`document.querySelector("[role='dialog']") ? null : true`), "dialog closed before the overlapped dash");
    const overlap = await waitFor(async () => evaluate(`(() => {
      const line = document.querySelector('line[data-connector-key="liver"]');
      const svg = line && line.ownerSVGElement;
      if (!svg) return null;
      svg.scrollIntoView({ block: "center" });
      const point = svg.createSVGPoint();
      point.x = 213.96;
      point.y = 138.71;
      const screen = point.matrixTransform(svg.getScreenCTM());
      if (!screen) return null;
      const x = Math.round(screen.x);
      const y = Math.round(screen.y);
      const hit = document.elementFromPoint(x, y);
      const target = hit && hit.closest("line[data-connector-key]");
      if (!target) return null;
      return { x, y, key: target.getAttribute("data-connector-key") };
    })()`), "visible Digestion dash under the Liver target");
    assert.equal(overlap.key, "liver", "the expanded Liver target is painted over the Digestion dash");
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: overlap.x, y: overlap.y, button: "left", clickCount: 1 });
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: overlap.x, y: overlap.y, button: "left", clickCount: 1 });
    const digestionOpened = await waitFor(async () => evaluate(`(() => {
      const dialog = document.querySelector("[role='dialog']");
      return dialog ? dialog.getAttribute("aria-label") : null;
    })()`), "digestion detail from the visible dash");
    assert.match(digestionOpened, /Digestion/);
    await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    await waitFor(async () => evaluate(`document.querySelector("[role='dialog']") ? null : true`), "dialog closed before the off-stroke release");
    const offStroke = await waitFor(async () => evaluate(`(() => {
      const line = document.querySelector('line[data-connector-key="liver"]');
      const svg = line && line.ownerSVGElement;
      if (!svg) return null;
      svg.scrollIntoView({ block: "center" });
      const box = line.getBoundingClientRect();
      if (box.width < 8 || box.height < 8) return null;
      const x1 = Number(line.getAttribute("x1"));
      const y1 = Number(line.getAttribute("y1"));
      const x2 = Number(line.getAttribute("x2"));
      const y2 = Number(line.getAttribute("y2"));
      const matrix = svg.getScreenCTM();
      if (!matrix) return null;
      const inverse = matrix.inverse();
      const toLocal = (x, y) => {
        const point = svg.createSVGPoint();
        point.x = x;
        point.y = y;
        return point.matrixTransform(inverse);
      };
      const strokeDistance = (local) => {
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len2 = dx * dx + dy * dy;
        const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((local.x - x1) * dx + (local.y - y1) * dy) / len2));
        return Math.hypot(local.x - (x1 + t * dx), local.y - (y1 + t * dy));
      };
      const toScreen = (x, y) => {
        const point = svg.createSVGPoint();
        point.x = x;
        point.y = y;
        const screen = point.matrixTransform(matrix);
        return { x: Math.round(screen.x), y: Math.round(screen.y) };
      };
      const press = toScreen(231.72, 147.23);
      const pressed = document.elementFromPoint(press.x, press.y);
      const pressedLine = pressed && pressed.closest("line[data-connector-key]");
      if (!pressedLine || pressedLine.getAttribute("data-connector-key") !== "liver") return null;
      let release = null;
      for (let x = box.left + 1; x < box.right && !release; x += 4) {
        for (let y = box.top + 1; y < box.bottom; y += 4) {
          const sx = Math.round(x);
          const sy = Math.round(y);
          if (sx < box.left || sx > box.right || sy < box.top || sy > box.bottom) continue;
          const distance = strokeDistance(toLocal(sx, sy));
          if (distance <= 7) continue;
          release = { x: sx, y: sy, distance };
          break;
        }
      }
      if (!release) return null;
      return { press, release };
    })()`), "a point inside the Liver box and off its stroke");
    assert.ok(offStroke.release.distance > 7);
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: offStroke.press.x, y: offStroke.press.y, button: "left", clickCount: 1 });
    await c("Input.dispatchMouseEvent", { type: "mouseMoved", x: offStroke.release.x, y: offStroke.release.y, button: "left" });
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: offStroke.release.x, y: offStroke.release.y, button: "left", clickCount: 1 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const afterOffStroke = await evaluate(`document.querySelector("[role='dialog']") ? "open" : "closed"`);
    assert.equal(afterOffStroke, "closed", "releasing inside the connector box and off its stroke does not open it");
    await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    await waitFor(async () => evaluate(`document.querySelector("[role='dialog']") ? null : true`), "dialog closed before scroll checks");
    const clamp = await waitFor(async () => evaluate(`(() => {
      const scroller = document.querySelector("[data-app-scroll]");
      scroller.scrollTop = 0;
      scroller.scrollLeft = 0;
      const button = [...document.querySelectorAll("button")].find((el) => (el.getAttribute("aria-label") || "").startsWith("Vision") && el.closest("svg"));
      if (!button) return null;
      const box = button.getBoundingClientRect();
      if (box.width < 8 || box.top < 0 || box.bottom > window.innerHeight) return null;
      const x = Math.round(box.x + box.width / 2);
      const y = Math.round(box.y + box.height / 2);
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit.closest("button") !== button) return null;
      if (scroller.scrollTop !== 0 || scroller.scrollLeft !== 0) return null;
      return { x, y, top: scroller.scrollTop, left: scroller.scrollLeft };
    })()`), "vision label before a clamped scroll");
    assert.equal(clamp.top, 0);
    assert.equal(clamp.left, 0);
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: clamp.x, y: clamp.y, button: "left", clickCount: 1 });
    const clamped = await evaluate(`(() => {
      const scroller = document.querySelector("[data-app-scroll]");
      const beforeTop = scroller.scrollTop;
      const beforeLeft = scroller.scrollLeft;
      scroller.scrollTo({ top: scroller.scrollTop, left: -80 });
      scroller.scrollTop = -40;
      return { beforeTop, beforeLeft, top: scroller.scrollTop, left: scroller.scrollLeft };
    })()`);
    assert.equal(clamped.top, clamped.beforeTop, "a clamped vertical write leaves the page where it was");
    assert.equal(clamped.left, clamped.beforeLeft, "a clamped horizontal write leaves the page where it was");
    assert.equal(clamped.top, 0);
    assert.equal(clamped.left, 0);
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: clamp.x, y: clamp.y, button: "left", clickCount: 1 });
    const clampOpened = await waitFor(async () => evaluate(`(() => {
      const dialog = document.querySelector("[role='dialog']");
      return dialog ? dialog.innerText.slice(0, 40) : null;
    })()`), "system detail after a clamped scroll");
    assert.match(clampOpened, /Vision/);
    await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    await waitFor(async () => evaluate(`document.querySelector("[role='dialog']") ? null : true`), "dialog closed before scrollTo");
    const roundTrip = await waitFor(async () => evaluate(`(() => {
      const button = [...document.querySelectorAll("button")].find((el) => (el.getAttribute("aria-label") || "").startsWith("Vision") && el.closest("svg"));
      if (!button) return null;
      const box = button.getBoundingClientRect();
      if (box.width < 8) return null;
      const x = Math.round(box.x + box.width / 2);
      const y = Math.round(box.y + box.height / 2);
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit.closest("button") !== button) return null;
      return { x, y };
    })()`), "vision label before scrollTo");
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: roundTrip.x, y: roundTrip.y, button: "left", clickCount: 1 });
    await evaluate(`(() => {
      const scroller = document.querySelector("[data-app-scroll]");
      const top = scroller.scrollTop;
      scroller.scrollTo(0, top + 90);
      scroller.scrollTo(0, top);
    })()`);
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: roundTrip.x, y: roundTrip.y, button: "left", clickCount: 1 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const afterScrollTo = await evaluate(`document.querySelector("[role='dialog']") ? "open" : "closed"`);
    assert.equal(afterScrollTo, "closed", "a scrollTo away and back does not open the label");
    const voicePoint = await waitFor(async () => evaluate(`(() => {
      const button = document.querySelector('button[aria-label="Voice assistant"]');
      if (!button) return null;
      button.scrollIntoView({ block: "center", inline: "center" });
      const box = button.getBoundingClientRect();
      if (box.width < 8 || box.height < 8) return null;
      if (box.top < 0 || box.bottom > window.innerHeight || box.left < 0 || box.right > window.innerWidth) return null;
      const x = Math.round(box.left + box.width / 2);
      const y = Math.round(box.top + box.height / 2);
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit.closest('button[aria-label="Voice assistant"]') !== button) return null;
      return { x, y };
    })()`), "voice button");
    await evaluate("window.__voiceOpens = 0");
    await c("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: voicePoint.x, y: voicePoint.y, id: 1 }] });
    await c("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 8, y: 8, id: 1 }] });
    await c("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const afterSlide = await evaluate("window.__voiceOpens || 0");
    assert.equal(afterSlide, 0, "a touch that leaves Voice before release keeps the assistant closed");
    const awayFromVoice = await evaluate(`(() => {
      const button = document.querySelector('button[aria-label="Voice assistant"]');
      const box = button.getBoundingClientRect();
      const x = Math.round(box.left + box.width / 2);
      const y = Math.max(8, Math.round(box.top - 28));
      const hit = document.elementFromPoint(x, y);
      const onVoice = !!(hit && hit.closest('button[aria-label="Voice assistant"]') === button);
      return { x, y, onVoice };
    })()`);
    assert.equal(awayFromVoice.onVoice, false, "the away point sits off the Voice button");
    await evaluate("window.__voiceOpens = 0");
    await c("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: voicePoint.x, y: voicePoint.y, id: 1 }] });
    await c("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: awayFromVoice.x, y: awayFromVoice.y, id: 1 }] });
    await c("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: voicePoint.x, y: voicePoint.y, id: 1 }] });
    await c("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const afterVoiceReturn = await evaluate("window.__voiceOpens || 0");
    assert.equal(afterVoiceReturn, 0, "a touch that leaves Voice and returns before release keeps the assistant closed");
    await c("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: voicePoint.x, y: voicePoint.y, id: 1 }] });
    await c("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const afterTap = await waitFor(async () => evaluate("window.__voiceOpens === 1 ? 1 : null"), "voice tap");
    assert.equal(afterTap, 1, "a touch that stays on Voice opens the assistant");
    const corner = await evaluate(`(() => {
      const button = document.querySelector('button[aria-label="Voice assistant"]');
      const box = button.getBoundingClientRect();
      const x = Math.round(box.left + 1);
      const y = Math.round(box.top + 1);
      const hit = document.elementFromPoint(x, y);
      const onVoice = !!(hit && hit.closest('button[aria-label="Voice assistant"]') === button);
      return { x, y, onVoice, insideBox: x >= box.left && x <= box.right && y >= box.top && y <= box.bottom };
    })()`);
    assert.equal(corner.insideBox, true, "the sample sits inside the Voice button's box");
    assert.equal(corner.onVoice, false, "the rounded corner is outside the Voice button");
    await evaluate(`(() => {
      window.__voiceEvents = [];
      const onVoice = (event) => {
        const voice = event.target && event.target.closest && event.target.closest('button[aria-label="Voice assistant"]');
        if (!voice) return;
        window.__voiceEvents.push({ type: event.type, x: event.clientX, y: event.clientY, pointerId: event.pointerId, trusted: event.isTrusted });
      };
      window.addEventListener("pointerup", onVoice, true);
      window.addEventListener("click", onVoice, true);
    })()`);
    await evaluate("window.__voiceOpens = 0");
    await c("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: voicePoint.x, y: voicePoint.y, id: 1 }] });
    await c("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: corner.x, y: corner.y, id: 1 }] });
    await c("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const trustedCornerEvents = await evaluate("window.__voiceEvents.filter((event) => event.trusted)");
    const cornerRelease = trustedCornerEvents.find((event) => event.type === "pointerup");
    const cornerClick = trustedCornerEvents.find((event) => event.type === "click");
    const nativeCorner = !!(cornerRelease && cornerClick);
    await t.test("a trusted corner release and click reach Voice", { skip: nativeCorner ? false : "Chrome did not deliver a trusted corner pointerup and click to Voice" }, () => {
      assert.ok(Math.abs(cornerRelease.x - corner.x) <= 2 && Math.abs(cornerRelease.y - corner.y) <= 2, "the captured release lands in the rounded corner");
      assert.equal(cornerClick.trusted, true, "the follow-up click is a trusted event");
    });
    if (nativeCorner) {
      const afterCorner = await evaluate("window.__voiceOpens || 0");
      assert.equal(afterCorner, 0, "a captured release in the rounded corner keeps the assistant closed");
    }
    await t.test("a dispatched corner release and click keep Voice closed", async () => {
      await evaluate("window.__voiceOpens = 0");
      const synthetic = await evaluate(`(() => {
        const seen = [];
        const button = document.querySelector('button[aria-label="Voice assistant"]');
        const note = (event) => {
          const voice = event.target && event.target.closest && event.target.closest('button[aria-label="Voice assistant"]');
          if (!voice) return;
          seen.push({ type: event.type, x: event.clientX, y: event.clientY, trusted: event.isTrusted });
        };
        window.addEventListener("pointerup", note, true);
        window.addEventListener("click", note, true);
        const box = button.getBoundingClientRect();
        const centerX = Math.round(box.left + box.width / 2);
        const centerY = Math.round(box.top + box.height / 2);
        button.dispatchEvent(new PointerEvent("pointerdown", {
          bubbles: true, cancelable: true, clientX: centerX, clientY: centerY, pointerId: 11, pointerType: "touch", isPrimary: true,
        }));
        button.dispatchEvent(new PointerEvent("pointerup", {
          bubbles: true, cancelable: true, clientX: ${corner.x}, clientY: ${corner.y}, pointerId: 11, pointerType: "touch", isPrimary: true,
        }));
        button.dispatchEvent(new MouseEvent("click", {
          bubbles: true, cancelable: true, detail: 1, clientX: ${corner.x}, clientY: ${corner.y},
        }));
        return seen;
      })()`);
      assert.ok(synthetic.some((event) => event.type === "pointerup" && event.trusted === false), "the dispatched corner release reaches Voice");
      assert.ok(synthetic.some((event) => event.type === "click" && event.trusted === false), "the dispatched click reaches Voice");
      assert.equal(await evaluate("window.__voiceOpens || 0"), 0, "the dispatched corner release keeps the assistant closed");
    });
    await evaluate("window.__voiceOpens = 0");
    await c("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: voicePoint.x, y: voicePoint.y, id: 1 }] });
    await c("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const afterCornerTap = await waitFor(async () => evaluate("window.__voiceOpens === 1 ? 1 : null"), "voice tap after the corner");
    assert.equal(afterCornerTap, 1, "a touch that stays on Voice opens the assistant after the corner release");
    await t.test("a swipe that ends in the floating clearance keeps its offset when the queued dock settles", async () => {
      await evaluate("window.__setStageHeight(780)");
      await new Promise((resolve) => setTimeout(resolve, 50));
      const floating = await evaluate(`(() => {
        const scroller = document.querySelector("[data-app-scroll]");
        const voice = document.querySelector('button[aria-label="Voice assistant"]');
        scroller.scrollTop = 0;
        scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
        return {
          docked: voice.getAttribute("data-voice-docked"),
          padding: parseFloat(getComputedStyle(scroller).paddingBottom) || 0,
          frame: scroller.parentElement.getBoundingClientRect().height,
          footer: document.querySelector("[data-app-footer]").getBoundingClientRect().height,
        };
      })()`);
      assert.equal(floating.docked, "false", "the tall screen keeps the voice button floating");
      assert.ok(floating.padding >= 90, "the floating layout keeps its bottom clearance");
      const stageHeight = Math.ceil(floating.footer + 110);
      await evaluate(`(() => {
        const scroller = document.querySelector("[data-app-scroll]");
        const rect = scroller.getBoundingClientRect();
        const point = { clientX: rect.left + 24, clientY: rect.top + 24 };
        scroller.dispatchEvent(new PointerEvent("pointerdown", {
          bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch", isPrimary: true, button: 0, ...point,
        }));
        const touch = new Touch({ identifier: 7, target: scroller, ...point });
        scroller.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, cancelable: true, touches: [touch], changedTouches: [touch] }));
        scroller.scrollTop = 48;
        scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
        scroller.dispatchEvent(new PointerEvent("pointerup", {
          bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch", isPrimary: true, button: 0, ...point,
        }));
        window.__setStageHeight(${stageHeight});
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 80));
      const queued = await evaluate(`(() => {
        const scroller = document.querySelector("[data-app-scroll]");
        const voice = document.querySelector('button[aria-label="Voice assistant"]');
        return {
          docked: voice.getAttribute("data-voice-docked"),
          frame: scroller.parentElement.getBoundingClientRect().height,
          padding: parseFloat(getComputedStyle(scroller).paddingBottom) || 0,
        };
      })()`);
      assert.equal(queued.docked, "false", "the moving swipe keeps the voice button floating while the short screen is queued");
      assert.ok(queued.frame < 129, "the queued screen crosses the docking threshold");
      assert.ok(queued.padding >= 90, "the queued dock leaves the floating clearance in place");
      const placed = await evaluate(`(() => {
        const scroller = document.querySelector("[data-app-scroll]");
        const voice = document.querySelector('button[aria-label="Voice assistant"]');
        const padding = parseFloat(getComputedStyle(scroller).paddingBottom) || 0;
        const max = scroller.scrollHeight - scroller.clientHeight;
        const unpaddedMax = Math.max(0, scroller.scrollHeight - padding - scroller.clientHeight);
        scroller.scrollTop = max;
        scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
        return {
          top: scroller.scrollTop,
          max,
          unpaddedMax,
          padding,
          docked: voice.getAttribute("data-voice-docked"),
        };
      })()`);
      assert.equal(placed.docked, "false", "Voice is still floating when the swipe reaches the floating clearance");
      assert.ok(placed.top > placed.unpaddedMax, `the saved offset exceeds the unpadded maximum (${placed.top} past ${placed.unpaddedMax})`);
      const beforeSettle = await evaluate(`document.querySelector("[data-app-scroll]").scrollTop`);
      assert.ok(Math.abs(beforeSettle - placed.top) < 1, "the offset is captured before the swipe settles");
      await evaluate(`(() => {
        const scroller = document.querySelector("[data-app-scroll]");
        const touch = new Touch({ identifier: 7, target: scroller, clientX: 24, clientY: 24 });
        scroller.dispatchEvent(new TouchEvent("touchend", { bubbles: true, cancelable: true, touches: [], changedTouches: [touch] }));
        scroller.dispatchEvent(new Event("scrollend", { bubbles: true }));
      })()`);
      await new Promise((resolve) => setTimeout(resolve, 200));
      const settled = await evaluate(`(() => {
        const scroller = document.querySelector("[data-app-scroll]");
        const voice = document.querySelector('button[aria-label="Voice assistant"]');
        return {
          top: scroller.scrollTop,
          docked: voice.getAttribute("data-voice-docked"),
          padding: parseFloat(getComputedStyle(scroller).paddingBottom) || 0,
          room: parseFloat(scroller.querySelector("[data-kept-room]")?.style.height) || 0,
          bounds: scroller.getBoundingClientRect().height <= scroller.parentElement.getBoundingClientRect().height + 0.5,
        };
      })()`);
      assert.equal(settled.docked, "true", "the queued dock applies when the swipe settles");
      assert.equal(settled.padding === 0 && settled.room >= 90 && settled.bounds, true, "the settled dock keeps the clearance inside the wrapper");
      assert.ok(Math.abs(settled.top - beforeSettle) < 1, `the swipe that ends in the floating clearance keeps its offset (${settled.top} from ${beforeSettle}, docked ${settled.docked}, padding ${settled.padding})`);
      const opensBefore = await evaluate("window.__voiceOpens || 0");
      const tapPoint = await evaluate(`(() => {
        const button = document.querySelector('button[aria-label="Voice assistant"]');
        const box = button.getBoundingClientRect();
        return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
      })()`);
      await c("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: tapPoint.x, y: tapPoint.y, id: 9 }] });
      await c("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      const opened = await waitFor(async () => evaluate(`(() => {
        const dialog = document.querySelector('[role="dialog"][aria-label="Voice dialog"]');
        return dialog && (window.__voiceOpens || 0) > ${opensBefore} ? window.__voiceOpens : null;
      })()`), "voice dialog");
      assert.ok(opened > opensBefore, "the complete Voice tap opens the assistant");
      const whileOpen = await evaluate(`(() => {
        const scroller = document.querySelector("[data-app-scroll]");
        const voice = document.querySelector('button[aria-label="Voice assistant"]');
        return {
          top: scroller.scrollTop,
          docked: voice.getAttribute("data-voice-docked"),
          padding: parseFloat(getComputedStyle(scroller).paddingBottom) || 0,
          room: parseFloat(scroller.querySelector("[data-kept-room]")?.style.height) || 0,
          dialog: !!document.querySelector('[role="dialog"][aria-label="Voice dialog"]'),
        };
      })()`);
      assert.equal(whileOpen.dialog, true, "the Voice dialog stays open");
      assert.equal(whileOpen.docked, "true", "Voice stays docked while its dialog is open");
      assert.equal(whileOpen.padding === 0 && whileOpen.room >= 90, true, "the open dialog keeps the retained clearance");
      assert.ok(Math.abs(whileOpen.top - beforeSettle) < 1, `the open dialog keeps the swipe offset (${whileOpen.top} from ${beforeSettle})`);
      await evaluate(`document.querySelector('[aria-label="Close voice"]').click()`);
      await waitFor(async () => evaluate(`document.querySelector('[role="dialog"][aria-label="Voice dialog"]') ? null : "closed"`), "voice dialog closed");
      const afterClose = await evaluate(`(() => {
        const scroller = document.querySelector("[data-app-scroll]");
        const voice = document.querySelector('button[aria-label="Voice assistant"]');
        return {
          top: scroller.scrollTop,
          docked: voice.getAttribute("data-voice-docked"),
          padding: parseFloat(getComputedStyle(scroller).paddingBottom) || 0,
          room: parseFloat(scroller.querySelector("[data-kept-room]")?.style.height) || 0,
        };
      })()`);
      assert.equal(afterClose.docked, "true", "Voice stays docked after its dialog closes");
      assert.equal(afterClose.padding === 0 && afterClose.room >= 90, true, "closing the dialog keeps the retained clearance");
      assert.ok(Math.abs(afterClose.top - beforeSettle) < 1, `closing the dialog keeps the swipe offset (${afterClose.top} from ${beforeSettle})`);
    });
    await t.test("a native wheel that crosses the docking line keeps its offset through the voice assistant", async () => {
      await evaluate("window.__productionVoice = false; window.__closeVoice()");
      await evaluate("window.__setStageHeight(780)");
      await new Promise((resolve) => setTimeout(resolve, 50));
      const floating = await evaluate(`(() => {
        const scroller = document.querySelector("[data-app-scroll]");
        const voice = document.querySelector('button[aria-label="Voice assistant"]');
        scroller.scrollTop = 0;
        scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
        const box = scroller.getBoundingClientRect();
        return {
          docked: voice.getAttribute("data-voice-docked"),
          padding: parseFloat(getComputedStyle(scroller).paddingBottom) || 0,
          footer: document.querySelector("[data-app-footer]").getBoundingClientRect().height,
          x: Math.round(box.left + box.width / 2),
          y: Math.round(box.top + Math.min(box.height / 2, 180)),
        };
      })()`);
      assert.equal(floating.docked, "false", "the tall screen keeps the voice button floating");
      const short = Math.ceil(floating.footer + 110);
      for (let step = 0; step < 3; step += 1) {
        await c("Input.dispatchMouseEvent", { type: "mouseWheel", x: floating.x, y: floating.y, deltaX: 0, deltaY: 280 });
      }
      await evaluate(`(() => {
        const scroller = document.querySelector("[data-app-scroll]");
        scroller.addEventListener("wheel", () => window.__setStageHeight(${short}), { capture: true, once: true });
      })()`);
      await c("Input.dispatchMouseEvent", { type: "mouseWheel", x: floating.x, y: floating.y, deltaX: 0, deltaY: 280 });
      await new Promise((resolve) => setTimeout(resolve, 240));
      const settled = await evaluate(`(() => {
        const scroller = document.querySelector("[data-app-scroll]");
        const voice = document.querySelector('button[aria-label="Voice assistant"]');
        return {
          top: scroller.scrollTop,
          docked: voice.getAttribute("data-voice-docked"),
          frame: scroller.parentElement.getBoundingClientRect().height,
          padding: parseFloat(getComputedStyle(scroller).paddingBottom) || 0,
        };
      })()`);
      assert.ok(settled.top > 0, `the native wheel reaches a nonzero offset (${settled.top})`);
      assert.ok(settled.frame < 129, "the wheel crosses the docking threshold");
      assert.equal(settled.docked, "true", "the voice button docks when the native wheel settles");
      const beforeSettle = settled.top;
      await evaluate("window.__productionVoice = true; window.__voiceOpens = 0");
      const tapPoint = await evaluate(`(() => {
        const button = document.querySelector('button[aria-label="Voice assistant"]');
        const box = button.getBoundingClientRect();
        return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
      })()`);
      await c("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: tapPoint.x, y: tapPoint.y, id: 11 }] });
      await c("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      const opened = await waitFor(async () => evaluate(`(() => {
        const dialog = document.querySelector('[role="dialog"][aria-label="Voice assistant"]');
        return dialog ? dialog.getAttribute("aria-label") : null;
      })()`), "production voice dialog");
      assert.equal(opened, "Voice assistant", "the Voice tap opens the production assistant");
      const whileOpen = await evaluate(`(() => {
        const scroller = document.querySelector("[data-app-scroll]");
        const voice = document.querySelector('button[aria-label="Voice assistant"]');
        const dialog = document.querySelector('[role="dialog"][aria-label="Voice assistant"]');
        return {
          top: scroller.scrollTop,
          docked: voice.getAttribute("data-voice-docked"),
          padding: parseFloat(getComputedStyle(scroller).paddingBottom) || 0,
          focused: !!dialog && dialog.contains(document.activeElement),
        };
      })()`);
      assert.equal(whileOpen.focused, true, "the production assistant holds focus");
      assert.equal(whileOpen.docked, "true", "Voice stays docked while the production assistant is open");
      assert.ok(Math.abs(whileOpen.top - beforeSettle) < 1, `the open assistant keeps the wheel offset (${whileOpen.top} from ${beforeSettle})`);
      await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
      await waitFor(async () => evaluate(`document.querySelector('[role="dialog"][aria-label="Voice assistant"]') ? null : "closed"`), "production voice dialog closed");
      const afterClose = await evaluate(`(() => {
        const scroller = document.querySelector("[data-app-scroll]");
        const voice = document.querySelector('button[aria-label="Voice assistant"]');
        return {
          top: scroller.scrollTop,
          docked: voice.getAttribute("data-voice-docked"),
          padding: parseFloat(getComputedStyle(scroller).paddingBottom) || 0,
        };
      })()`);
      assert.equal(afterClose.docked, "true", "Voice stays docked after the production assistant closes");
      assert.ok(Math.abs(afterClose.top - beforeSettle) < 1, `closing the assistant keeps the wheel offset (${afterClose.top} from ${beforeSettle})`);
    });
  } finally {
    if (ws && ws.readyState !== WebSocket.CLOSED) ws.close();
    await stopChrome(chrome);
    if (server) await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 40 });
  }
});

test("a paused Home scrollbar thumb keeps the daily tip closed until the thumb is released", { skip: chromeBin ? false : "optional real-browser check; set CHROME_PATH or install Chrome and run npm run test:browser" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "scrollbar-tip-"));
  let server = null;
  let chrome = null;
  let ws = null;
  try {
    const outfile = join(dir, "harness.js");
    await build({
      stdin: {
        contents: `import { createRoot } from "react-dom/client";
import App from ${JSON.stringify(join(process.cwd(), "src/App.jsx"))};
window.addEventListener("error", (event) => {
  document.body.dataset.bootError = event.message || "error";
});
try {
  createRoot(document.getElementById("root")).render(<App />);
  document.body.dataset.booted = "yes";
} catch (error) {
  document.body.dataset.bootError = String(error);
}
`,
        resolveDir: process.cwd(),
        sourcefile: "scrollbar-tip.jsx",
        loader: "jsx",
      },
      bundle: true,
      format: "iife",
      platform: "browser",
      outfile,
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"development"' },
    });
    const script = readFileSync(outfile);
    const css = await productionStylesheet();
    server = createServer((request, response) => {
      serveApp(request, response, script, css);
    });
    const port = await listen(server);
    const profile = join(dir, "chrome");
    let spawnError = null;
    chrome = spawn(chromeBin, [...chromeLaunchArgs(profile), "--disable-features=OverlayScrollbar"], { detached: true, stdio: "ignore" });
    chrome.on("error", (error) => { spawnError = error; });
    const debugPort = await waitFor(async () => {
      if (spawnError) throw spawnError;
      try {
        const active = readFileSync(join(profile, "DevToolsActivePort"), "utf8");
        const assigned = Number(active.split("\n")[0]);
        return Number.isInteger(assigned) && assigned > 0 ? assigned : null;
      } catch {
        return null;
      }
    }, "devtools port");
    const version = await waitFor(async (remainingMs) => {
      if (spawnError) throw spawnError;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.max(1, remainingMs));
      try {
        const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`, { signal: controller.signal });
        return await response.json();
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    }, "chrome");
    ws = new WebSocket(version.webSocketDebuggerUrl);
    let id = 0;
    const pending = new Map();
    const failPending = (error) => {
      for (const { reject } of pending.values()) reject(error);
      pending.clear();
    };
    ws.addEventListener("message", (event) => {
      const data = JSON.parse(event.data);
      if (data.id && pending.has(data.id)) {
        const { resolve, reject } = pending.get(data.id);
        pending.delete(data.id);
        data.error ? reject(new Error(JSON.stringify(data.error))) : resolve(data.result);
      }
    });
    ws.addEventListener("error", () => failPending(new Error("debugger socket error")));
    ws.addEventListener("close", () => failPending(new Error("debugger socket closed")));
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("debugger socket timed out")), 4000);
      ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("debugger socket failed")); }, { once: true });
    });
    const call = (method, params = {}, sessionId) => {
      const msgId = ++id;
      return new Promise((resolve, reject) => {
        if (ws.readyState !== WebSocket.OPEN) {
          reject(new Error("debugger socket is not open"));
          return;
        }
        const timer = setTimeout(() => {
          pending.delete(msgId);
          reject(new Error(`debugger command timed out: ${method}`));
        }, 8000);
        pending.set(msgId, {
          resolve: (value) => { clearTimeout(timer); resolve(value); },
          reject: (error) => { clearTimeout(timer); reject(error); },
        });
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
    await applyAppViewport(c, 390, 780);
    await c("Page.navigate", { url: `http://127.0.0.1:${port}/` });
    const started = await waitFor(async () => evaluate(`(() => {
      if (document.body && document.body.dataset.bootError) return { bootError: document.body.dataset.bootError };
      const start = [...document.querySelectorAll("button")].find((button) => (button.textContent || "").includes("Get Started"));
      if (!start) return null;
      start.click();
      return "clicked";
    })()`), "welcome");
    assert.equal(started, "clicked");
    const thumb = await waitFor(async () => evaluate(`(() => {
      const scroller = document.querySelector("[data-app-scroll]");
      if (!scroller) return null;
      const box = scroller.getBoundingClientRect();
      const gutter = scroller.offsetWidth - scroller.clientWidth;
      if (gutter < 8 || scroller.clientHeight < 200 || scroller.scrollHeight <= scroller.clientHeight + 40) return null;
      const x = Math.round(box.right - gutter / 2);
      let y = 0;
      for (let sample = Math.round(box.top + 28); sample < box.bottom - 28; sample += 12) {
        if (document.elementFromPoint(x, sample) === scroller) { y = sample; break; }
      }
      if (!y) return { x, gutter, height: box.height, miss: true };
      return { x, y, top: scroller.scrollTop, gutter };
    })()`), "scrollbar thumb");
    assert.equal(!!thumb.y, true, JSON.stringify(thumb));
    await evaluate(`(() => {
      window.__scrollbarScrolls = 0;
      window.__documentPointers = 0;
      const scroller = document.querySelector("[data-app-scroll]");
      scroller.addEventListener("scroll", () => { window.__scrollbarScrolls += 1; });
      const swallow = (event) => {
        if (!event.isTrusted || event.pointerType === "touch") return;
        event.stopImmediatePropagation();
      };
      window.addEventListener("pointerdown", swallow, true);
      window.addEventListener("pointerup", swallow, true);
      window.addEventListener("pointercancel", swallow, true);
      document.addEventListener("pointerdown", () => { window.__documentPointers += 1; }, true);
      return true;
    })()`);
    const before = thumb.top;
    const clamped = await evaluate(`(() => {
      const scroller = document.querySelector("[data-app-scroll]");
      const top = scroller.scrollTop;
      scroller.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -40 }));
      return scroller.scrollTop === top;
    })()`);
    assert.equal(clamped, true, "a wheel at the top of Home stays clamped");
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: thumb.x, y: thumb.y, button: "left", buttons: 1, clickCount: 1 });
    let dragged = null;
    let releaseY = thumb.y;
    for (let step = 1; step <= 8; step += 1) {
      releaseY = thumb.y + step * 18;
      await evaluate(`document.querySelector("[data-app-scroll]").dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -40 }))`);
      await c("Input.dispatchMouseEvent", { type: "mouseMoved", x: thumb.x, y: releaseY, button: "left", buttons: 1 });
      dragged = await evaluate(`({ top: document.querySelector("[data-app-scroll]").scrollTop, scrolls: window.__scrollbarScrolls, pointers: window.__documentPointers })`);
      if (dragged.top > before) break;
    }
    assert.equal(dragged.pointers, 0, "the scrollbar press stays with the browser");
    assert.equal(dragged.scrolls, 1, "the thumb produces a single scroll");
    assert.ok(dragged.top > before, "one movement of the scrollbar thumb moves Home");
    const wheelUntil = Date.now() + 700;
    while (Date.now() < wheelUntil) {
      await evaluate(`document.querySelector("[data-app-scroll]").dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -40 }))`);
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    await evaluate(`(() => {
      document.body.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 9, pointerType: "mouse", button: 0 }));
      document.body.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 3, pointerType: "touch", button: 0 }));
      document.body.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: 3, pointerType: "touch" }));
      return true;
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 700));
    const duringHold = await evaluate(`!!document.querySelector("[aria-label=\\"Today's Health Tip\\"]")`);
    assert.equal(duringHold, false, "the daily tip stays closed while the scrollbar thumb is held still");
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: thumb.x, y: releaseY, button: "left", buttons: 0, clickCount: 1 });
    const opened = await waitFor(async () => evaluate(`document.querySelector("[aria-label=\\"Today's Health Tip\\"]") ? "open" : null`), "daily tip after the thumb is released");
    assert.equal(opened, "open");
    const shell = await evaluate(`(() => {
      const roots = [...document.querySelectorAll("#nh-modal-root")];
      const scroller = document.querySelector("[data-app-scroll]");
      const dialog = document.querySelector("[aria-label=\\"Today's Health Tip\\"]");
      const frame = document.querySelector(".nh-shell, .nh-wide-shell");
      const root = roots[0];
      const box = scroller.getBoundingClientRect();
      const dialogBox = dialog.getBoundingClientRect();
      return {
        oneRoot: roots.length === 1,
        owned: !!frame && frame.contains(root),
        positioned: getComputedStyle(root).position === "absolute",
        measured: scroller.style.height === "auto" && box.height > 120 && box.bottom <= window.innerHeight + 1,
        dialogInView: dialogBox.height > 40 && dialogBox.top >= 0 && dialogBox.bottom <= window.innerHeight + 1,
      };
    })()`);
    assert.equal(shell.oneRoot, true, "App keeps a single modal root");
    assert.equal(shell.owned, true, "the modal root stays in the App shell");
    assert.equal(shell.positioned, true, "the modal root keeps the App position");
    assert.equal(shell.measured, true, "the scrollport follows the driver viewport");
    assert.equal(shell.dialogInView, true, "the daily tip stays inside the driver viewport");
    const covered = await evaluate(`(() => {
      const scroller = document.querySelector("[data-app-scroll]");
      const root = document.getElementById("nh-modal-root");
      const background = [...root.parentElement.children].find((el) => el !== root && el.contains(scroller));
      const box = scroller.getBoundingClientRect();
      const gutter = scroller.offsetWidth - scroller.clientWidth;
      const x = Math.round(box.right - Math.max(gutter, 8) / 2);
      const y = Math.round(box.top + 40);
      const dialog = document.querySelector("[aria-label=\\"Today's Health Tip\\"]");
      const backdrop = dialog.firstElementChild;
      const hit = document.elementFromPoint(x, y);
      const backdropBox = backdrop.getBoundingClientRect();
      const bx = Math.round(backdropBox.left + backdropBox.width / 2);
      let by = 0;
      for (let sample = Math.round(backdropBox.top + 8); sample < backdropBox.bottom - 8; sample += 12) {
        if (document.elementFromPoint(bx, sample) === backdrop) { by = sample; break; }
      }
      return {
        inert: !!background && background.inert === true,
        scrollbarCovered: hit !== scroller,
        x: bx,
        y: by,
        backdropHit: by > 0,
      };
    })()`);
    assert.equal(covered.inert, true, "the open daily tip keeps the Home background inert");
    assert.equal(covered.scrollbarCovered, true, "the open tip covers the Home scrollbar");
    assert.equal(covered.backdropHit, true, "a point above the tip card is the backdrop");
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: covered.x, y: covered.y, button: "left", buttons: 1, clickCount: 1 });
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: covered.x, y: covered.y, button: "left", buttons: 0, clickCount: 1 });
    const dismissed = await waitFor(async () => evaluate(`document.querySelector("[aria-label=\\"Today's Health Tip\\"]") ? null : "closed"`), "daily tip after the backdrop click");
    assert.equal(dismissed, "closed", "a backdrop click dismisses the open daily tip");
    await new Promise((resolve) => setTimeout(resolve, 700));
    const stayedClosed = await evaluate(`!!document.querySelector("[aria-label=\\"Today's Health Tip\\"]")`);
    assert.equal(stayedClosed, false, "the backdrop click keeps the daily tip closed");
  } finally {
    if (ws && ws.readyState !== WebSocket.CLOSED) ws.close();
    await stopChrome(chrome);
    if (server) await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 40 });
  }
});

test("a browser-owned Home scrollbar drag keeps the daily tip closed while it moves and opens it when scrolling stops", { skip: chromeBin ? false : "optional real-browser check; set CHROME_PATH or install Chrome and run npm run test:browser" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "scrollbar-owned-"));
  let server = null;
  let chrome = null;
  let ws = null;
  try {
    const outfile = join(dir, "harness.js");
    await build({
      stdin: {
        contents: `import { createRoot } from "react-dom/client";
import App from ${JSON.stringify(join(process.cwd(), "src/App.jsx"))};
window.addEventListener("error", (event) => {
  document.body.dataset.bootError = event.message || "error";
});
try {
  createRoot(document.getElementById("root")).render(<App />);
  document.body.dataset.booted = "yes";
} catch (error) {
  document.body.dataset.bootError = String(error);
}
`,
        resolveDir: process.cwd(),
        sourcefile: "scrollbar-owned.jsx",
        loader: "jsx",
      },
      bundle: true,
      format: "iife",
      platform: "browser",
      outfile,
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"development"' },
    });
    const script = readFileSync(outfile);
    const css = await productionStylesheet();
    server = createServer((request, response) => {
      serveApp(request, response, script, css);
    });
    const port = await listen(server);
    const profile = join(dir, "chrome");
    let spawnError = null;
    chrome = spawn(chromeBin, [...chromeLaunchArgs(profile), "--disable-features=OverlayScrollbar"], { detached: true, stdio: "ignore" });
    chrome.on("error", (error) => { spawnError = error; });
    const debugPort = await waitFor(async () => {
      if (spawnError) throw spawnError;
      try {
        const active = readFileSync(join(profile, "DevToolsActivePort"), "utf8");
        const assigned = Number(active.split("\n")[0]);
        return Number.isInteger(assigned) && assigned > 0 ? assigned : null;
      } catch {
        return null;
      }
    }, "devtools port");
    const version = await waitFor(async (remainingMs) => {
      if (spawnError) throw spawnError;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.max(1, remainingMs));
      try {
        const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`, { signal: controller.signal });
        return await response.json();
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    }, "chrome");
    ws = new WebSocket(version.webSocketDebuggerUrl);
    let id = 0;
    const pending = new Map();
    const failPending = (error) => {
      for (const { reject } of pending.values()) reject(error);
      pending.clear();
    };
    ws.addEventListener("message", (event) => {
      const data = JSON.parse(event.data);
      if (data.id && pending.has(data.id)) {
        const { resolve, reject } = pending.get(data.id);
        pending.delete(data.id);
        data.error ? reject(new Error(JSON.stringify(data.error))) : resolve(data.result);
      }
    });
    ws.addEventListener("error", () => failPending(new Error("debugger socket error")));
    ws.addEventListener("close", () => failPending(new Error("debugger socket closed")));
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("debugger socket timed out")), 4000);
      ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("debugger socket failed")); }, { once: true });
    });
    const call = (method, params = {}, sessionId) => {
      const msgId = ++id;
      return new Promise((resolve, reject) => {
        if (ws.readyState !== WebSocket.OPEN) {
          reject(new Error("debugger socket is not open"));
          return;
        }
        const timer = setTimeout(() => {
          pending.delete(msgId);
          reject(new Error(`debugger command timed out: ${method}`));
        }, 8000);
        pending.set(msgId, {
          resolve: (value) => { clearTimeout(timer); resolve(value); },
          reject: (error) => { clearTimeout(timer); reject(error); },
        });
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
    await applyAppViewport(c, 390, 780);
    await c("Page.navigate", { url: `http://127.0.0.1:${port}/` });
    const started = await waitFor(async () => evaluate(`(() => {
      if (document.body && document.body.dataset.bootError) return { bootError: document.body.dataset.bootError };
      const start = [...document.querySelectorAll("button")].find((button) => (button.textContent || "").includes("Get Started"));
      if (!start) return null;
      start.click();
      return "clicked";
    })()`), "welcome");
    assert.equal(started, "clicked");
    const thumb = await waitFor(async () => evaluate(`(() => {
      const scroller = document.querySelector("[data-app-scroll]");
      if (!scroller) return null;
      const box = scroller.getBoundingClientRect();
      const gutter = scroller.offsetWidth - scroller.clientWidth;
      if (gutter < 8 || scroller.clientHeight < 200 || scroller.scrollHeight <= scroller.clientHeight + 40) return null;
      const x = Math.round(box.right - gutter / 2);
      let y = 0;
      for (let sample = Math.round(box.top + 28); sample < box.bottom - 28; sample += 12) {
        if (document.elementFromPoint(x, sample) === scroller) { y = sample; break; }
      }
      if (!y) return null;
      return { x, y, top: scroller.scrollTop };
    })()`), "scrollbar thumb");
    const scrollendReady = await evaluate(`(() => {
      window.__scrollbarScrolls = 0;
      window.__documentPointers = 0;
      window.__wheels = 0;
      const scroller = document.querySelector("[data-app-scroll]");
      scroller.addEventListener("scroll", () => { window.__scrollbarScrolls += 1; });
      scroller.addEventListener("wheel", () => { window.__wheels += 1; }, true);
      const swallow = (event) => {
        if (window.__allowPointers) return;
        if (!event.isTrusted || event.pointerType === "touch") return;
        event.stopImmediatePropagation();
      };
      window.addEventListener("pointerdown", swallow, true);
      window.addEventListener("pointerup", swallow, true);
      window.addEventListener("pointercancel", swallow, true);
      document.addEventListener("pointerdown", () => { window.__documentPointers += 1; }, true);
      delete window.onscrollend;
      return "onscrollend" in window;
    })()`);
    assert.equal(scrollendReady, false, "the browser-owned drag runs without scrollend support");
    const before = thumb.top;
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: thumb.x, y: thumb.y, button: "left", buttons: 1, clickCount: 1 });
    let dragged = null;
    let releaseY = thumb.y;
    for (let step = 1; step <= 20; step += 1) {
      releaseY = thumb.y + step * 24;
      await c("Input.dispatchMouseEvent", { type: "mouseMoved", x: thumb.x, y: releaseY, button: "left", buttons: 1 });
      dragged = await evaluate(`({ top: document.querySelector("[data-app-scroll]").scrollTop, scrolls: window.__scrollbarScrolls, pointers: window.__documentPointers, wheels: window.__wheels })`);
      if (dragged.top > before && dragged.scrolls > 0) break;
    }
    assert.equal(dragged.pointers, 0, "the scrollbar press stays with the browser");
    assert.equal(dragged.wheels, 0, "the drag arrives with no wheel");
    assert.ok(dragged.top > before, "the browser-owned thumb moves Home");
    const whileMoving = await evaluate(`!!document.querySelector("[aria-label=\\"Today's Health Tip\\"]")`);
    assert.equal(whileMoving, false, "the daily tip stays closed while the browser-owned thumb is moving");
    await new Promise((resolve) => setTimeout(resolve, 250));
    const heldClosed = await evaluate(`!!document.querySelector("[aria-label=\\"Today's Health Tip\\"]")`);
    assert.equal(heldClosed, false, "a held browser-owned thumb leaves the daily tip closed");
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: thumb.x, y: releaseY, button: "left", buttons: 0, clickCount: 1 });
    const opened = await waitFor(async () => evaluate(`document.querySelector("[aria-label=\\"Today's Health Tip\\"]") ? "open" : null`), "daily tip after the browser-owned thumb is released");
    assert.equal(opened, "open");
    const paused = await evaluate(`(() => {
      const dialog = document.querySelector("[aria-label=\\"Today's Health Tip\\"]");
      const scroller = document.querySelector("[data-app-scroll]");
      const root = document.getElementById("nh-modal-root");
      const background = [...root.parentElement.children].find((el) => el !== root && el.contains(scroller));
      const box = scroller.getBoundingClientRect();
      const gutter = scroller.offsetWidth - scroller.clientWidth;
      const x = Math.round(box.right - Math.max(gutter, 8) / 2);
      let scrollbarFree = false;
      for (let sample = Math.round(box.top + 8); sample < box.bottom - 8; sample += 20) {
        if (document.elementFromPoint(x, sample) === scroller) scrollbarFree = true;
      }
      return {
        inert: !!background && background.inert === true,
        scrollbarFree,
        focusOutside: !!dialog && !dialog.contains(document.activeElement),
      };
    })()`);
    assert.equal(paused.inert, false, "a paused browser-owned thumb leaves Home active");
    assert.equal(paused.scrollbarFree, true, "a paused browser-owned thumb leaves the scrollbar available");
    assert.equal(paused.focusOutside, true, "a paused browser-owned thumb leaves focus on the page");
    const aligned = await waitFor(async () => evaluate(`(() => {
      const scroller = document.querySelector("[data-app-scroll]");
      const dialog = document.querySelector("[aria-label=\\"Today's Health Tip\\"]");
      const card = dialog ? dialog.querySelector(".nh-modal-card") : null;
      if (!scroller || !dialog || dialog.getAttribute("aria-modal") !== "false" || !card || !card.style.clipPath) return null;
      const box = scroller.getBoundingClientRect();
      const cardBox = card.getBoundingClientRect();
      const gutter = scroller.offsetWidth - scroller.clientWidth;
      if (gutter < 8 || cardBox.height < 40) return null;
      const track = scroller.clientHeight;
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      if (!(maxScroll > 40)) return null;
      const thumb = Math.max(Math.round(track * track / scroller.scrollHeight), 16);
      const travel = Math.max(track - thumb, 1);
      const overlapTop = Math.max(box.top + 8, cardBox.top + 8);
      const overlapBottom = Math.min(box.bottom - 8, cardBox.bottom - 8);
      if (!(overlapBottom > overlapTop + 4)) return null;
      const thumbTop = box.top + (scroller.scrollTop / maxScroll) * travel;
      const thumbBottom = thumbTop + thumb;
      const sharedTop = Math.max(thumbTop, overlapTop);
      const sharedBottom = Math.min(thumbBottom, overlapBottom);
      if (!(sharedBottom > sharedTop) && !window.__thumbPlaced) {
        const target = (overlapTop + overlapBottom) / 2 - box.top - thumb / 2;
        scroller.scrollTop = Math.max(0, Math.min(maxScroll, (target / travel) * maxScroll));
        window.__thumbPlaced = true;
        return null;
      }
      if (!(sharedBottom > sharedTop)) return null;
      const x = Math.round(box.right - gutter / 2);
      const y = Math.round((sharedTop + sharedBottom) / 2);
      if (document.elementFromPoint(x, y) !== scroller) return null;
      return { x, y, top: scroller.scrollTop, thumbTop: Math.round(thumbTop), thumbBottom: Math.round(thumbBottom) };
    })()`), "scrollbar thumb beside the settled modeless tip");
    assert.equal(!!aligned && aligned.y >= aligned.thumbTop && aligned.y <= aligned.thumbBottom, true, "the press sits on the thumb beside the tip");
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: aligned.x, y: aligned.y, button: "left", buttons: 1, clickCount: 1 });
    await new Promise((resolve) => setTimeout(resolve, 180));
    const still = await evaluate(`document.querySelector("[data-app-scroll]").scrollTop`);
    assert.equal(still === aligned.top, true, "a still press on the thumb beside the tip leaves Home still");
    const beforeFresh = still;
    let fresh = null;
    for (let step = 1; step <= 8; step += 1) {
      releaseY = aligned.y - step * 24;
      await c("Input.dispatchMouseEvent", { type: "mouseMoved", x: aligned.x, y: releaseY, button: "left", buttons: 1 });
      fresh = await evaluate(`({ top: document.querySelector("[data-app-scroll]").scrollTop })`);
      if (fresh.top < beforeFresh) break;
    }
    assert.equal(fresh.top < beforeFresh, true, "dragging the thumb beside the tip moves Home upward");
    releaseY = aligned.y;
    const resumedTop = await evaluate(`document.querySelector("[data-app-scroll]").scrollTop`);
    let resumed = null;
    for (let step = 1; step <= 8; step += 1) {
      releaseY += 24;
      await c("Input.dispatchMouseEvent", { type: "mouseMoved", x: thumb.x, y: releaseY, button: "left", buttons: 1 });
      resumed = await evaluate(`({ top: document.querySelector("[data-app-scroll]").scrollTop, open: !!document.querySelector("[aria-label=\\"Today's Health Tip\\"]") })`);
      if (resumed.top > resumedTop) break;
    }
    assert.ok(resumed.top > resumedTop, "the browser-owned thumb moves Home again");
    const closedAgain = await waitFor(async () => evaluate(`document.querySelector("[aria-label=\\"Today's Health Tip\\"]") ? null : "closed"`), "daily tip closes while the thumb moves");
    assert.equal(closedAgain, "closed", "the daily tip closes while the browser-owned thumb moves again");
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: thumb.x, y: releaseY, button: "left", buttons: 0, clickCount: 1 });
    const reopened = await waitFor(async () => evaluate(`document.querySelector("[aria-label=\\"Today's Health Tip\\"]") ? "open" : null`), "daily tip after the later thumb release");
    assert.equal(reopened, "open");
    const resting = await evaluate(`(() => {
      const scroller = document.querySelector("[data-app-scroll]");
      const root = document.getElementById("nh-modal-root");
      const background = [...root.parentElement.children].find((el) => el !== root && el.contains(scroller));
      return !!background && background.inert === true;
    })()`);
    assert.equal(resting, false, "the later pause leaves Home active");
    await evaluate("window.__allowPointers = true");
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: thumb.x, y: releaseY, button: "left", buttons: 0, clickCount: 1 });
    const voiceProbe = `(() => {
      const voice = document.querySelector('button[aria-label="Voice assistant"]');
      const card = document.querySelector("[aria-label=\\"Today's Health Tip\\"] .nh-modal-card");
      if (!voice) return null;
      const voiceBox = voice.getBoundingClientRect();
      if (voiceBox.width < 8 || voiceBox.height < 8) return null;
      const cardBox = card ? card.getBoundingClientRect() : null;
      const x = Math.round(voiceBox.left + voiceBox.width / 2);
      const y = Math.round(Math.min(voiceBox.bottom - 2, window.innerHeight - 2));
      const upperY = Math.round(Math.min(Math.max(voiceBox.top + 1, 0), window.innerHeight - 2));
      const hit = document.elementFromPoint(x, y);
      const upperHit = document.elementFromPoint(x, upperY);
      return {
        docked: voice.getAttribute("data-voice-docked") === "true",
        hit: !!(hit && (hit === voice || voice.contains(hit))),
        upper: !!(upperHit && (upperHit === voice || voice.contains(upperHit))),
        clear: cardBox ? cardBox.bottom <= voiceBox.top + 0.5 : true,
        focused: document.activeElement === voice,
        x,
        y,
      };
    })()`;
    const placeVoice = async (docked) => {
      await applyAppViewport(c, 390, docked ? 200 : 780);
      await evaluate(`window.dispatchEvent(new Event("resize"))`);
      return "placed";
    };
    const checkVoice = async (docked, label) => {
      await placeVoice(docked);
      const probe = await waitFor(async () => evaluate(`(() => {
        const probe = ${voiceProbe};
        return probe && probe.docked === ${docked} && probe.clear && probe.hit ? probe : null;
      })()`), label);
      assert.equal(probe.docked, docked, `${label} uses the ${docked ? "docked" : "floating"} Voice button`);
      assert.equal(probe.clear, true, `${label} keeps the modeless tip clear of Voice`);
      assert.equal(probe.hit, true, `${label} leaves Voice as the pointer target`);
      assert.equal(probe.upper, true, `${label} leaves Voice's upper edge pressable`);
      await c("Input.dispatchMouseEvent", { type: "mousePressed", x: probe.x, y: probe.y, button: "left", buttons: 1, clickCount: 1 });
      await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: probe.x, y: probe.y, button: "left", buttons: 0, clickCount: 1 });
      const opened = await waitFor(async () => evaluate(`document.querySelector('[role="dialog"][aria-label="Voice assistant"]') ? "open" : null`), `${label} opens Voice`);
      assert.equal(opened, "open");
      await c("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await c("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      const focused = await waitFor(async () => evaluate(`(() => {
        const voice = document.querySelector('button[aria-label="Voice assistant"]');
        if (document.activeElement !== voice) return null;
        const probe = ${voiceProbe};
        return probe && probe.docked === ${docked} && probe.clear && probe.hit && probe.focused ? probe : null;
      })()`), `${label} returns Voice focus`);
      assert.equal(focused.focused, true, `${label} leaves Voice focused`);
      assert.equal(focused.clear, true, `${label} keeps the focused Voice button clear of the tip`);
      assert.equal(focused.hit, true, `${label} keeps the focused Voice button as the pointer target`);
      assert.equal(focused.upper, true, `${label} keeps Voice's upper edge pressable`);
    };
    await checkVoice(false, "a tall scrollport");
    await checkVoice(true, "a short scrollport");
    await applyAppViewport(c, 390, 780);
    await evaluate(`window.dispatchEvent(new Event("resize"))`);
    const restored = await waitFor(async () => evaluate(`document.querySelector("[aria-label=\\"Today's Health Tip\\"]") ? "open" : null`), "the taller frame brings the modeless tip back");
    assert.equal(restored, "open");
    const released = await waitFor(async () => evaluate(`(() => {
      const dialog = document.querySelector("[aria-label=\\"Today's Health Tip\\"]");
      const scroller = document.querySelector("[data-app-scroll]");
      if (!dialog || !scroller) return null;
      const home = [...scroller.querySelectorAll("button")].find((button) => (button.textContent || "").includes("steps"));
      if (!home) return null;
      let homePressed = false;
      home.addEventListener("click", () => { homePressed = true; });
      home.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, buttons: 1, pointerId: 41, pointerType: "mouse", clientX: 24, clientY: 120 }));
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, buttons: 0, pointerId: 41, pointerType: "mouse", clientX: 24, clientY: 120 }));
      const root = document.getElementById("nh-modal-root");
      const background = [...root.parentElement.children].find((el) => el !== root && el.contains(scroller));
      const button = [...dialog.querySelectorAll("button")].find((item) => (item.textContent || "").includes("Got it"));
      if (!button) return null;
      const box = button.getBoundingClientRect();
      const x = Math.min(Math.round(box.left + 24), window.innerWidth - 2);
      const yStart = Math.min(box.bottom - 1, window.innerHeight - 1);
      let node = null;
      for (let sample = yStart; sample >= Math.max(0, box.top); sample -= 2) {
        const hit = document.elementFromPoint(x, Math.round(sample));
        if (hit && (hit === button || button.contains(hit))) { node = hit; break; }
      }
      const onButton = !!node;
      if (onButton) button.click();
      return {
        modal: dialog.getAttribute("aria-modal") === "true",
        inert: !!background && background.inert === true,
        onButton,
        homePressed,
      };
    })()`), "the paused tip stays open for Got it");
    await new Promise((resolve) => setTimeout(resolve, 50));
    const afterGotIt = await evaluate(`!!document.querySelector("[aria-label=\\"Today's Health Tip\\"]")`);
    assert.equal(released.modal, false, "an unrelated pointer release leaves the paused tip modeless");
    assert.equal(released.inert, false, "an unrelated pointer release leaves Home active");
    assert.equal(released.onButton, true, "Got it is the pointer target on the paused tip");
    assert.equal(afterGotIt, false, "a press on Got it dismisses the paused tip");
    assert.equal(released.homePressed, false, "a press on Got it leaves Home alone");
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: thumb.x, y: releaseY, button: "left", buttons: 0, clickCount: 1 });
  } finally {
    if (ws && ws.readyState !== WebSocket.CLOSED) ws.close();
    await stopChrome(chrome);
    if (server) await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 40 });
  }
});

test("a native Home scrollbar scrollend opens the daily tip and other scrolls leave it open", { skip: chromeBin ? false : "optional real-browser check; set CHROME_PATH or install Chrome and run npm run test:browser" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "scrollbar-scrollend-"));
  let server = null;
  let chrome = null;
  let ws = null;
  try {
    const outfile = join(dir, "harness.js");
    await build({
      stdin: {
        contents: `import { createRoot } from "react-dom/client";
import App from ${JSON.stringify(join(process.cwd(), "src/App.jsx"))};
window.addEventListener("error", (event) => {
  document.body.dataset.bootError = event.message || "error";
});
try {
  createRoot(document.getElementById("root")).render(<App />);
  document.body.dataset.booted = "yes";
} catch (error) {
  document.body.dataset.bootError = String(error);
}
`,
        resolveDir: process.cwd(),
        sourcefile: "scrollbar-scrollend.jsx",
        loader: "jsx",
      },
      bundle: true,
      format: "iife",
      platform: "browser",
      outfile,
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"development"' },
    });
    const script = readFileSync(outfile);
    const css = await productionStylesheet();
    server = createServer((request, response) => {
      serveApp(request, response, script, css);
    });
    const port = await listen(server);
    const profile = join(dir, "chrome");
    let spawnError = null;
    chrome = spawn(chromeBin, [...chromeLaunchArgs(profile), "--disable-features=OverlayScrollbar"], { detached: true, stdio: "ignore" });
    chrome.on("error", (error) => { spawnError = error; });
    const debugPort = await waitFor(async () => {
      if (spawnError) throw spawnError;
      try {
        const active = readFileSync(join(profile, "DevToolsActivePort"), "utf8");
        const assigned = Number(active.split("\n")[0]);
        return Number.isInteger(assigned) && assigned > 0 ? assigned : null;
      } catch {
        return null;
      }
    }, "devtools port");
    const version = await waitFor(async (remainingMs) => {
      if (spawnError) throw spawnError;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.max(1, remainingMs));
      try {
        const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`, { signal: controller.signal });
        return await response.json();
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    }, "chrome");
    ws = new WebSocket(version.webSocketDebuggerUrl);
    let id = 0;
    const pending = new Map();
    const failPending = (error) => {
      for (const { reject } of pending.values()) reject(error);
      pending.clear();
    };
    ws.addEventListener("message", (event) => {
      const data = JSON.parse(event.data);
      if (data.id && pending.has(data.id)) {
        const { resolve, reject } = pending.get(data.id);
        pending.delete(data.id);
        data.error ? reject(new Error(JSON.stringify(data.error))) : resolve(data.result);
      }
    });
    ws.addEventListener("error", () => failPending(new Error("debugger socket error")));
    ws.addEventListener("close", () => failPending(new Error("debugger socket closed")));
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("debugger socket timed out")), 4000);
      ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("debugger socket failed")); }, { once: true });
    });
    const call = (method, params = {}, sessionId) => {
      const msgId = ++id;
      return new Promise((resolve, reject) => {
        if (ws.readyState !== WebSocket.OPEN) {
          reject(new Error("debugger socket is not open"));
          return;
        }
        const timer = setTimeout(() => {
          pending.delete(msgId);
          reject(new Error(`debugger command timed out: ${method}`));
        }, 8000);
        pending.set(msgId, {
          resolve: (value) => { clearTimeout(timer); resolve(value); },
          reject: (error) => { clearTimeout(timer); reject(error); },
        });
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
    await applyAppViewport(c, 390, 780);
    await c("Page.navigate", { url: `http://127.0.0.1:${port}/` });
    const started = await waitFor(async () => evaluate(`(() => {
      if (document.body && document.body.dataset.bootError) return { bootError: document.body.dataset.bootError };
      const start = [...document.querySelectorAll("button")].find((button) => (button.textContent || "").includes("Get Started"));
      if (!start) return null;
      start.click();
      return "clicked";
    })()`), "welcome");
    assert.equal(started, "clicked");
    await waitFor(async () => evaluate(`(() => {
      const scroller = document.querySelector("[data-app-scroll]");
      if (!scroller) return null;
      if (scroller.clientHeight < 200 || scroller.scrollHeight <= scroller.clientHeight + 40) return null;
      return "ready";
    })()`), "Home scrollport");
    await evaluate(`(() => {
      window.__seq = [];
      const scroller = document.querySelector("[data-app-scroll]");
      document.addEventListener("pointerdown", () => window.__seq.push("pointerdown"), true);
      scroller.addEventListener("scroll", () => window.__seq.push("scroll"));
      scroller.addEventListener("scrollend", () => window.__seq.push("scrollend"));
      return true;
    })()`);
    const thumb = await waitFor(async () => evaluate(`(() => {
      const scroller = document.querySelector("[data-app-scroll]");
      if (!scroller) return null;
      const box = scroller.getBoundingClientRect();
      const gutter = scroller.offsetWidth - scroller.clientWidth;
      if (gutter < 8 || scroller.clientHeight < 200) return null;
      const x = Math.round(box.right - gutter / 2);
      let y = 0;
      for (let sample = Math.round(box.top + 28); sample < box.bottom - 28; sample += 12) {
        if (document.elementFromPoint(x, sample) === scroller) { y = sample; break; }
      }
      if (!y) return null;
      return { x, y, top: scroller.scrollTop };
    })()`), "scrollbar thumb");
    const beforeThumb = thumb.top;
    await c("Input.dispatchMouseEvent", { type: "mousePressed", x: thumb.x, y: thumb.y, button: "left", buttons: 1, clickCount: 1 });
    await new Promise((resolve) => setTimeout(resolve, 700));
    const heldStill = await evaluate(`!!document.querySelector("[aria-label=\\"Today's Health Tip\\"]")`);
    assert.equal(heldStill, false, "the daily tip stays closed while the thumb is held still past the tip deadline");
    let releaseY = thumb.y;
    let dragged = null;
    for (let step = 1; step <= 20; step += 1) {
      releaseY = thumb.y + step * 24;
      await c("Input.dispatchMouseEvent", { type: "mouseMoved", x: thumb.x, y: releaseY, button: "left", buttons: 1 });
      dragged = await evaluate(`({ top: document.querySelector("[data-app-scroll]").scrollTop, seq: window.__seq.join(",") })`);
      if (dragged.top > beforeThumb && dragged.seq.includes("scroll")) break;
    }
    assert.equal(dragged.seq.startsWith("pointerdown"), true, `the thumb press reaches the page before it scrolls (${dragged.seq})`);
    assert.equal(dragged.seq.includes("scroll"), true, `the browser scrolls from the thumb (${dragged.seq})`);
    assert.ok(dragged.top > beforeThumb, `the thumb moves Home (${dragged.seq})`);
    await new Promise((resolve) => setTimeout(resolve, 400));
    const paused = await evaluate(`({ seq: window.__seq.join(","), open: !!document.querySelector("[aria-label=\\"Today's Health Tip\\"]"), top: document.querySelector("[data-app-scroll]").scrollTop })`);
    assert.equal(paused.open, false, `the daily tip stays closed while the thumb is held (${paused.seq})`);
    assert.equal(paused.seq.includes("scrollend"), false, `the browser keeps the thumb drag open (${paused.seq})`);
    await c("Input.dispatchMouseEvent", { type: "mouseReleased", x: thumb.x, y: releaseY, button: "left", buttons: 0, clickCount: 1 });
    const ended = await waitFor(async () => evaluate(`window.__seq.includes("scrollend") ? window.__seq.join(",") : null`), "browser scrollend after the thumb is released");
    assert.equal(ended.indexOf("scroll") < ended.indexOf("scrollend"), true, `scroll arrives before scrollend (${ended})`);
    const opened = await waitFor(async () => evaluate(`document.querySelector("[aria-label=\\"Today's Health Tip\\"]") ? "open" : null`), "daily tip after the browser scrollend");
    assert.equal(opened, "open");
    const openedAt = await evaluate(`document.querySelector("[data-app-scroll]").scrollTop`);
    assert.ok(Math.abs(openedAt - paused.top) < 2, `opening the tip keeps the scrollbar offset (${openedAt} from ${paused.top})`);
    const programmed = await evaluate(`(() => {
      const scroller = document.querySelector("[data-app-scroll]");
      const before = scroller.scrollTop;
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, buttons: 1, pointerId: 4, pointerType: "mouse", clientX: 24, clientY: 24 }));
      scroller.scrollTop = before + 80;
      document.body.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, buttons: 0, pointerId: 4, pointerType: "mouse", clientX: 24, clientY: 24 }));
      return scroller.scrollTop > before;
    })()`);
    assert.equal(programmed, true, "a scripted scroll moves Home");
    await new Promise((resolve) => setTimeout(resolve, 80));
    const afterProgram = await evaluate(`!!document.querySelector("[aria-label=\\"Today's Health Tip\\"]")`);
    assert.equal(afterProgram, true, "an outside pointer and a programmatic scroll leave the daily tip open");
    const wheeled = await evaluate(`(() => {
      const scroller = document.querySelector("[data-app-scroll]");
      const before = scroller.scrollTop;
      scroller.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 80, clientX: 40, clientY: 120 }));
      scroller.scrollTop = before + 40;
      return scroller.scrollTop > before;
    })()`);
    assert.equal(wheeled, true, "a wheel moves Home");
    await new Promise((resolve) => setTimeout(resolve, 80));
    const afterWheel = await evaluate(`!!document.querySelector("[aria-label=\\"Today's Health Tip\\"]")`);
    assert.equal(afterWheel, true, "a wheel leaves the daily tip open");
  } finally {
    if (ws && ws.readyState !== WebSocket.CLOSED) ws.close();
    await stopChrome(chrome);
    if (server) await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 40 });
  }
});

test("a Space press dismisses Got it when the key releases on the button and restores Home focus", { skip: chromeBin ? false : "optional real-browser check; set CHROME_PATH or install Chrome and run npm run test:browser" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "tip-space-"));
  let server = null;
  let chrome = null;
  let ws = null;
  try {
    const outfile = join(dir, "harness.js");
    await build({
      stdin: {
        contents: `import { createRoot } from "react-dom/client";
import App from ${JSON.stringify(join(process.cwd(), "src/App.jsx"))};
window.addEventListener("error", (event) => {
  document.body.dataset.bootError = event.message || "error";
});
try {
  createRoot(document.getElementById("root")).render(<App />);
  document.body.dataset.booted = "yes";
} catch (error) {
  document.body.dataset.bootError = String(error);
}
`,
        resolveDir: process.cwd(),
        sourcefile: "tip-space.jsx",
        loader: "jsx",
      },
      bundle: true,
      format: "iife",
      platform: "browser",
      outfile,
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"development"' },
    });
    const script = readFileSync(outfile);
    const css = await productionStylesheet();
    server = createServer((request, response) => {
      serveApp(request, response, script, css);
    });
    const port = await listen(server);
    const profile = join(dir, "chrome");
    let spawnError = null;
    chrome = spawn(chromeBin, chromeLaunchArgs(profile), { detached: true, stdio: "ignore" });
    chrome.on("error", (error) => { spawnError = error; });
    const debugPort = await waitFor(async () => {
      if (spawnError) throw spawnError;
      try {
        const active = readFileSync(join(profile, "DevToolsActivePort"), "utf8");
        const assigned = Number(active.split("\n")[0]);
        return Number.isInteger(assigned) && assigned > 0 ? assigned : null;
      } catch {
        return null;
      }
    }, "devtools port");
    const version = await waitFor(async (remainingMs) => {
      if (spawnError) throw spawnError;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.max(1, remainingMs));
      try {
        const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`, { signal: controller.signal });
        return await response.json();
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    }, "chrome");
    ws = new WebSocket(version.webSocketDebuggerUrl);
    let id = 0;
    const pending = new Map();
    const failPending = (error) => {
      for (const { reject } of pending.values()) reject(error);
      pending.clear();
    };
    ws.addEventListener("message", (event) => {
      const data = JSON.parse(event.data);
      if (data.id && pending.has(data.id)) {
        const { resolve, reject } = pending.get(data.id);
        pending.delete(data.id);
        data.error ? reject(new Error(JSON.stringify(data.error))) : resolve(data.result);
      }
    });
    ws.addEventListener("error", () => failPending(new Error("debugger socket error")));
    ws.addEventListener("close", () => failPending(new Error("debugger socket closed")));
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("debugger socket timed out")), 4000);
      ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("debugger socket failed")); }, { once: true });
    });
    const call = (method, params = {}, sessionId) => {
      const msgId = ++id;
      return new Promise((resolve, reject) => {
        if (ws.readyState !== WebSocket.OPEN) {
          reject(new Error("debugger socket is not open"));
          return;
        }
        const timer = setTimeout(() => {
          pending.delete(msgId);
          reject(new Error(`debugger command timed out: ${method}`));
        }, 8000);
        pending.set(msgId, {
          resolve: (value) => { clearTimeout(timer); resolve(value); },
          reject: (error) => { clearTimeout(timer); reject(error); },
        });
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
    await applyAppViewport(c, 390, 780);
    await c("Page.navigate", { url: `http://127.0.0.1:${port}/` });
    const started = await waitFor(async () => evaluate(`(() => {
      if (document.body && document.body.dataset.bootError) return { bootError: document.body.dataset.bootError };
      const start = [...document.querySelectorAll("button")].find((button) => (button.textContent || "").includes("Get Started"));
      if (!start) return null;
      start.click();
      return "clicked";
    })()`), "welcome");
    assert.equal(started, "clicked");
    const opened = await waitFor(async () => evaluate(`document.querySelector("[aria-label=\\"Today's Health Tip\\"]") ? "open" : null`), "daily tip");
    assert.equal(opened, "open");
    const focused = await evaluate(`(() => {
      const dialog = document.querySelector("[aria-label=\\"Today's Health Tip\\"]");
      const button = [...dialog.querySelectorAll("button")].find((item) => (item.textContent || "").includes("Got it"));
      button.focus();
      return document.activeElement === button;
    })()`);
    assert.equal(focused, true, "Got it takes focus");
    const space = { key: " ", code: "Space", windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 };
    await c("Input.dispatchKeyEvent", { type: "keyDown", ...space });
    const held = await evaluate(`(() => {
      const dialog = document.querySelector("[aria-label=\\"Today's Health Tip\\"]");
      const button = dialog && [...dialog.querySelectorAll("button")].find((item) => (item.textContent || "").includes("Got it"));
      return { open: !!dialog, focused: !!button && document.activeElement === button };
    })()`);
    assert.equal(held.open && held.focused, true, "Space going down leaves the tip open with focus on Got it");
    const moved = await evaluate(`(() => {
      const dialog = document.querySelector("[aria-label=\\"Today's Health Tip\\"]");
      const region = dialog.querySelector("[data-modal-scroll]");
      region.focus();
      return document.activeElement === region;
    })()`);
    assert.equal(moved, true, "focus can leave Got it before Space releases");
    await c("Input.dispatchKeyEvent", { type: "keyUp", ...space });
    const cancelled = await evaluate(`!!document.querySelector("[aria-label=\\"Today's Health Tip\\"]")`);
    assert.equal(cancelled, true, "releasing Space away from Got it leaves the tip open");
    await evaluate(`(() => {
      const dialog = document.querySelector("[aria-label=\\"Today's Health Tip\\"]");
      const button = [...dialog.querySelectorAll("button")].find((item) => (item.textContent || "").includes("Got it"));
      button.focus();
    })()`);
    await c("Input.dispatchKeyEvent", { type: "keyDown", ...space });
    await c("Input.dispatchKeyEvent", { type: "keyUp", ...space });
    const restored = await waitFor(async () => evaluate(`(() => {
      if (document.querySelector("[aria-label=\\"Today's Health Tip\\"]")) return null;
      const home = document.querySelector("[data-app-scroll]");
      const active = document.activeElement;
      return home && (active === home || home.contains(active)) ? "home" : null;
    })()`), "Home focus after Space releases on Got it");
    assert.equal(restored, "home", "releasing Space on Got it dismisses the tip and returns focus to Home");
  } finally {
    if (ws && ws.readyState !== WebSocket.CLOSED) ws.close();
    await stopChrome(chrome);
    if (server) await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 40 });
  }
});
