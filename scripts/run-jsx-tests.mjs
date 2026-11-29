import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";

const cacheRoot = join(process.cwd(), "node_modules/.cache");
mkdirSync(cacheRoot, { recursive: true });
const outdir = mkdtempSync(join(cacheRoot, "body-map-paint-"));
const outfile = join(outdir, "bodyMapPaint.test.js");
let status = 1;
try {
  await build({
    entryPoints: ["src/bodyMapPaint.test.jsx"],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile,
    jsx: "automatic",
    external: ["jsdom"],
  });
  const result = spawnSync(process.execPath, ["--test", "--test-force-exit", outfile], { stdio: "inherit" });
  status = result.status ?? 1;
} finally {
  rmSync(outdir, { recursive: true, force: true });
}
process.exit(status);
