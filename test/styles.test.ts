// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The pages toggle screens with the `hidden` attribute. An author `display` rule on the same
// elements would silently override it, so the stylesheets must keep `[hidden]` hidden.
describe.each([
  ["popup", "src/popup/popup.html", "src/popup/popup.css"],
  ["options", "src/options/options.html", "src/options/options.css"],
])("%s stylesheet", (_name, htmlPath, cssPath) => {
  it("keeps hidden sections hidden", () => {
    document.documentElement.innerHTML = readFileSync(htmlPath, "utf8");
    const style = document.createElement("style");
    style.textContent = readFileSync(cssPath, "utf8");
    document.head.appendChild(style);
    const section = document.createElement("section");
    section.hidden = true;
    document.body.appendChild(section);
    expect(getComputedStyle(section).display).toBe("none");
  });
});
