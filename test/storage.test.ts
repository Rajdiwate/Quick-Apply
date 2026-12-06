import { afterEach, describe, expect, it, vi } from "vitest";
import { loadSettings, missingForEmail, pickResume } from "../src/lib/storage";

const cv = { name: "cv.pdf", base64: "AA==" };
const ai = { name: "AI.pdf", base64: "QQ==" };

function stubStorage(settings: unknown) {
  vi.stubGlobal("chrome", { storage: { local: { get: async () => ({ settings }) } } });
}

describe("storage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("turns a single saved resume into a one-item list", async () => {
    stubStorage({ apiKey: "k", resume: cv });
    const s = await loadSettings();
    expect(s.resumes).toEqual([cv]);
    expect("resume" in s).toBe(false);
  });

  it("keeps a saved list and defaults to none", async () => {
    stubStorage({ resumes: [cv, ai] });
    expect((await loadSettings()).resumes).toEqual([cv, ai]);
    stubStorage(undefined);
    expect((await loadSettings()).resumes).toEqual([]);
  });

  it("lists Resume as missing for email when none is stored", () => {
    const s = { apiKey: "k", profile: "p", templateSubject: "s", templateBody: "b", resumes: [] };
    expect(missingForEmail(s)).toEqual(["Resume"]);
    expect(missingForEmail({ ...s, resumes: [cv] })).toEqual([]);
  });

  it("picks a resume by file name, else the first", () => {
    expect(pickResume([cv, ai], "AI.pdf")).toBe(ai);
    expect(pickResume([cv, ai], "Missing.pdf")).toBe(cv);
    expect(pickResume([cv, ai], null)).toBe(cv);
    expect(pickResume([], "AI.pdf")).toBeUndefined();
  });
});
