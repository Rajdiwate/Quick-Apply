import { describe, expect, it } from "vitest";
import { appendSent, findRecentDuplicate } from "../src/lib/sentLog";

const now = new Date("2026-12-05T12:00:00Z");
const entry = { to: "Jane@Acme.com", role: "SDE II", sentAt: "2026-12-04T12:00:00Z" };

describe("sentLog", () => {
  it("warns for same address and role within 48h, ignoring case and spaces", () => {
    expect(findRecentDuplicate([entry], "jane@acme.com", "  sde ii ", now)).toEqual(entry);
  });

  it("does not warn for a different role", () => {
    expect(findRecentDuplicate([entry], "jane@acme.com", "SDE III", now)).toBeUndefined();
  });

  it("does not warn after 48h", () => {
    expect(
      findRecentDuplicate([entry], "jane@acme.com", "SDE II", new Date("2026-12-06T12:00:01Z")),
    ).toBeUndefined();
  });

  it("with no role, finds the latest email to the address for any role", () => {
    const later = { to: "jane@acme.com", role: "Staff", sentAt: "2026-12-05T09:00:00Z" };
    expect(findRecentDuplicate([entry, later], " JANE@acme.com", null, now)).toEqual(later);
    expect(findRecentDuplicate([entry], "bob@acme.com", null, now)).toBeUndefined();
  });

  it("appends and drops entries older than 90 days", () => {
    const old = { to: "a@b.c", role: "x", sentAt: "2026-09-01T00:00:00Z" };
    const result = appendSent([old], { to: "n@b.c", role: "y", sentAt: now.toISOString() }, now);
    expect(result.map((e) => e.to)).toEqual(["n@b.c"]);
  });
});
