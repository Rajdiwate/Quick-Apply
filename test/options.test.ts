// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { initOptions } from "../src/options/options";
import type { Request, Response } from "../src/lib/messages";
import type { Settings } from "../src/lib/storage";
import { DEFAULT_PROFILE } from "../src/lib/template";

const html = readFileSync("src/options/options.html", "utf8");

const saved: Settings = {
  apiKey: "sk-test",
  profile: "Me",
  templateSubject: "S",
  templateBody: "B",
  resume: { name: "cv.pdf", base64: "AA==" },
};

function setup(settings: Settings, status: { email: string | null } = { email: null }) {
  document.documentElement.innerHTML = html;
  const saves: Partial<Settings>[] = [];
  const requests: Request[] = [];
  const deps = {
    load: async () => settings,
    save: async (patch: Partial<Settings>) => {
      saves.push(patch);
    },
    send: async (r: Request): Promise<Response<any>> => {
      requests.push(r);
      if (r.type === "gmailSignOut") return { ok: true, value: { email: null } };
      if (r.type === "gmailSignIn") return { ok: true, value: { email: "me@example.com" } };
      return { ok: true, value: status };
    },
  };
  return { deps, saves, requests };
}

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

describe("settings page", () => {
  beforeEach(() => {
    document.documentElement.innerHTML = "";
  });

  it("loads saved settings into the form and shows the resume name", async () => {
    const { deps } = setup(saved);
    await initOptions(document, deps);
    expect($<HTMLInputElement>("#apiKey").value).toBe("sk-test");
    expect($<HTMLTextAreaElement>("#profile").value).toBe("Me");
    expect($<HTMLInputElement>("#templateSubject").value).toBe("S");
    expect($<HTMLTextAreaElement>("#templateBody").value).toBe("B");
    expect($("#resumeInfo").textContent).toContain("cv.pdf");
  });

  it("shows example text as placeholders, never as values that could be saved", async () => {
    const { deps, saves } = setup({ ...saved, profile: "", templateSubject: "", templateBody: "", resume: null });
    await initOptions(document, deps);
    expect($<HTMLTextAreaElement>("#profile").value).toBe("");
    expect($<HTMLTextAreaElement>("#profile").placeholder).toBe(DEFAULT_PROFILE);
    expect($<HTMLInputElement>("#templateSubject").value).toBe("");
    expect($<HTMLInputElement>("#templateSubject").placeholder.length).toBeGreaterThan(0);
    expect($<HTMLTextAreaElement>("#templateBody").placeholder.length).toBeGreaterThan(0);
    expect($("#resumeInfo").textContent).toContain("No resume yet");
    $("#save").click();
    await new Promise((r) => setTimeout(r, 20));
    expect(saves[0].profile).toBe("");
  });

  it("saves the form, reading the chosen pdf as base64", async () => {
    const { deps, saves } = setup({ ...saved, resume: null });
    await initOptions(document, deps);
    $<HTMLInputElement>("#apiKey").value = "sk-new";
    $<HTMLTextAreaElement>("#profile").value = "New me";
    $<HTMLInputElement>("#templateSubject").value = "Subj";
    $<HTMLTextAreaElement>("#templateBody").value = "Body";
    const file = new File(["%PDF"], "cv.pdf", { type: "application/pdf" });
    Object.defineProperty($("#resume"), "files", { value: [file], configurable: true });
    $("#save").click();
    await new Promise((r) => setTimeout(r, 20));
    expect(saves).toEqual([
      {
        apiKey: "sk-new",
        profile: "New me",
        templateSubject: "Subj",
        templateBody: "Body",
        resume: { name: "cv.pdf", base64: btoa("%PDF") },
      },
    ]);
    expect($("#saved").textContent).toContain("Saved");
  });

  it("keeps the stored resume when no new file is chosen", async () => {
    const { deps, saves } = setup(saved);
    await initOptions(document, deps);
    $("#save").click();
    await new Promise((r) => setTimeout(r, 20));
    expect(saves[0].resume).toEqual(saved.resume);
  });

  it("shows the signed-in address and toggles sign out", async () => {
    const { deps, requests } = setup(saved, { email: "me@example.com" });
    await initOptions(document, deps);
    expect($("#gmailStatus").textContent).toContain("me@example.com");
    expect($("#gmailButton").textContent).toBe("Sign out");
    $("#gmailButton").click();
    await new Promise((r) => setTimeout(r, 20));
    expect(requests.map((r) => r.type)).toEqual(["gmailStatus", "gmailSignOut"]);
    expect($("#gmailButton").textContent).toBe("Sign in with Google");
    expect($("#gmailStatus").textContent).toContain("Not signed in");
  });
});
