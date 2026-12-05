import { describe, expect, it } from "vitest";
import { hasUnfilled, placeholders } from "../src/lib/template";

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
});
