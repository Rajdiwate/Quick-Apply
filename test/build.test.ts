import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";

describe("build", () => {
  beforeAll(() => {
    execSync("node build.mjs", { stdio: "inherit" });
  });

  it("emits every entry the manifest refers to", () => {
    const manifest = JSON.parse(readFileSync("dist/manifest.json", "utf8"));
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.background.service_worker).toBe("worker.js");
    expect(manifest.action.default_popup).toBe("popup.html");
    expect(manifest.options_page).toBe("options.html");
    expect([...manifest.permissions].sort()).toEqual([
      "activeTab",
      "identity",
      "scripting",
      "storage",
      "unlimitedStorage",
    ]);
    for (const f of [
      "popup.html",
      "popup.js",
      "popup.css",
      "options.html",
      "options.js",
      "options.css",
      "worker.js",
      "content.js",
    ]) {
      expect(existsSync(`dist/${f}`), f).toBe(true);
    }
  });

  it("bundles content.js as a classic script (no import/export)", () => {
    const src = readFileSync("dist/content.js", "utf8");
    expect(src).not.toMatch(/^\s*(import|export)\b/m);
  });
});
