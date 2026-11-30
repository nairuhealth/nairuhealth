import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { build } from "esbuild";
import { jsxTestBuildDefine, jsxTestProcessEnv } from "../scripts/jsx-test-build.mjs";

test("the readme states where Chrome cases run", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.equal(readme.includes("`npm test` runs the jsdom suite and leaves the browser file unrun"), true);
  assert.equal(readme.includes("Chrome-dependent cases skip when Chrome is unavailable"), true);
  assert.equal(readme.includes("npm run test:browser"), true);
  assert.equal(readme.includes("failing `npm test`"), false);
});

test("the rendered suite keeps React's development build when NODE_ENV is production", async () => {
  assert.equal(jsxTestBuildDefine["process.env.NODE_ENV"], '"development"');
  assert.equal(jsxTestProcessEnv({ NODE_ENV: "production", PATH: process.env.PATH }).NODE_ENV, "development");
  mkdirSync(join(process.cwd(), "tmp"), { recursive: true });
  const dir = mkdtempSync(join(process.cwd(), "tmp/jsx-env-"));
  const entry = join(dir, "act-check.mjs");
  const outfile = join(dir, "act-check.bundle.mjs");
  writeFileSync(entry, "import { act } from \"react-dom/test-utils\";\nawait act(async () => {});\nprocess.exit(0);\n");
  try {
    await build({
      entryPoints: [entry],
      bundle: true,
      platform: "node",
      format: "esm",
      outfile,
      external: ["jsdom"],
      define: jsxTestBuildDefine,
    });
    const result = spawnSync(process.execPath, [outfile], {
      env: jsxTestProcessEnv({ ...process.env, NODE_ENV: "production" }),
      encoding: "utf8",
      timeout: 10000,
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
