import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";

const outdir = join(process.cwd(), "node_modules/.cache/body-map-paint");
rmSync(outdir, { recursive: true, force: true });
mkdirSync(outdir, { recursive: true });
const outfile = join(outdir, "bodyMapPaint.test.js");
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
process.exit(result.status ?? 1);
