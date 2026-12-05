import { describe, expect, it } from "vitest";
import { fillTemplate, hasUnfilled, placeholders } from "../src/lib/template";

describe("template", () => {
  it("lists unique placeholders in order", () => {
    expect(placeholders("Hi {{name}}, re {{ role }} at {{company}} — {{name}}")).toEqual([
      "name",
      "role",
      "company",
    ]);
  });

  it("detects unfilled placeholders", () => {
    expect(hasUnfilled("Hi {{name}}")).toBe(true);
    expect(hasUnfilled("Hi Jane")).toBe(false);
  });

  it("fills placeholders from values and leaves unknown ones visible", () => {
    expect(fillTemplate("Re {{ role }} at {{company}}, hi {{name}}", { role: "SDE II", company: "Acme", name: null })).toBe(
      "Re SDE II at Acme, hi {{name}}",
    );
    expect(fillTemplate("No blanks", {})).toBe("No blanks");
  });
});
