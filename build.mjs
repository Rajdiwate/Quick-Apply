// Builds the extension into dist/. Each entry is bundled as a classic script (IIFE):
// content.js is injected with chrome.scripting, which cannot load ES modules.
import { build, context } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";

const watch = process.argv.includes("--watch");

const options = {
  entryPoints: {
    popup: "src/popup/popup.ts",
    options: "src/options/options.ts",
    worker: "src/background/worker.ts",
    content: "src/content/content.ts",
  },
  bundle: true,
  format: "iife",
  target: "chrome120",
  outdir: "dist",
  sourcemap: true,
  minify: true,
  logLevel: "info",
  define: { "process.env.NODE_ENV": '"production"' },
};

const staticFiles = [
  "manifest.json",
  "src/popup/popup.html",
  "src/popup/popup.css",
  "src/options/options.html",
  "src/options/options.css",
];

function copyStatic() {
  mkdirSync("dist", { recursive: true });
  for (const file of staticFiles) {
    cpSync(file, `dist/${file.split("/").pop()}`);
  }
}

rmSync("dist", { recursive: true, force: true });
copyStatic();

if (watch) {
  const ctx = await context(options);
  await ctx.watch();
  console.log("watching src/ (static files are copied once; rerun for html/css/manifest changes)");
} else {
  await build(options);
}
