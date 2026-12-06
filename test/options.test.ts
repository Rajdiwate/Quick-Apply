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
  resumes: [{ name: "cv.pdf", base64: "AA==" }],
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
const tick = () => new Promise((r) => setTimeout(r, 20));

async function pick(...files: File[]) {
  Object.defineProperty($("#resume"), "files", { value: files, configurable: true });
  $("#resume").dispatchEvent(new Event("change"));
  await tick();
}

const pdf = (body: string, name: string) => new File([body], name, { type: "application/pdf" });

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
    expect($("#resumeList").textContent).toContain("cv.pdf");
    expect($("#resumeInfo").hidden).toBe(true);
  });

  it("shows example text as placeholders, never as values that could be saved", async () => {
    const { deps, saves } = setup({ ...saved, profile: "", templateSubject: "", templateBody: "", resumes: [] });
    await initOptions(document, deps);
    expect($<HTMLTextAreaElement>("#profile").value).toBe("");
    expect($<HTMLTextAreaElement>("#profile").placeholder).toBe(DEFAULT_PROFILE);
    expect($<HTMLInputElement>("#templateSubject").value).toBe("");
    expect($<HTMLInputElement>("#templateSubject").placeholder.length).toBeGreaterThan(0);
    expect($<HTMLTextAreaElement>("#templateBody").placeholder.length).toBeGreaterThan(0);
    expect($("#resumeInfo").textContent).toContain("No resume yet");
    expect($("#resumeInfo").hidden).toBe(false);
    $("#save").click();
    await new Promise((r) => setTimeout(r, 20));
    expect(saves[0].profile).toBe("");
  });

  it("saves the form, reading every chosen pdf as base64", async () => {
    const { deps, saves } = setup({ ...saved, resumes: [] });
    await initOptions(document, deps);
    $<HTMLInputElement>("#apiKey").value = "sk-new";
    $<HTMLTextAreaElement>("#profile").value = "New me";
    $<HTMLInputElement>("#templateSubject").value = "Subj";
    $<HTMLTextAreaElement>("#templateBody").value = "Body";
    await pick(pdf("%PDF", "Backend.pdf"), pdf("%PDF-ai", "AI.pdf"));
    expect($("#saved").textContent).toBe("Click Save to apply");
    $("#save").click();
    await new Promise((r) => setTimeout(r, 20));
    expect(saves).toEqual([
      {
        apiKey: "sk-new",
        profile: "New me",
        templateSubject: "Subj",
        templateBody: "Body",
        resumes: [
          { name: "Backend.pdf", base64: btoa("%PDF") },
          { name: "AI.pdf", base64: btoa("%PDF-ai") },
        ],
      },
    ]);
    expect($("#resumeList").textContent).toContain("AI.pdf");
    expect($("#saved").textContent).toContain("Saved");
  });

  it("keeps the stored resumes when no new file is chosen", async () => {
    const { deps, saves } = setup(saved);
    await initOptions(document, deps);
    $("#save").click();
    await new Promise((r) => setTimeout(r, 20));
    expect(saves[0].resumes).toEqual(saved.resumes);
  });

  it("replaces a resume with the same file name where it stands and keeps the others", async () => {
    const ai = { name: "AI.pdf", base64: "QQ==" };
    const { deps, saves } = setup({ ...saved, resumes: [...saved.resumes, ai] });
    await initOptions(document, deps);
    await pick(pdf("%PDF-2", "cv.pdf"));
    $("#save").click();
    await tick();
    expect(saves[0].resumes).toEqual([{ name: "cv.pdf", base64: btoa("%PDF-2") }, ai]);
  });

  it("adds a second pick to the first and keeps one file per name", async () => {
    const { deps, saves } = setup({ ...saved, resumes: [] });
    await initOptions(document, deps);
    await pick(pdf("%PDF-b", "Backend.pdf"));
    await pick(pdf("%PDF-a1", "AI.pdf"), pdf("%PDF-a2", "AI.pdf"));
    $("#save").click();
    await tick();
    expect(saves[0].resumes).toEqual([
      { name: "Backend.pdf", base64: btoa("%PDF-b") },
      { name: "AI.pdf", base64: btoa("%PDF-a2") },
    ]);
  });

  it("does not report Saved when a resume is removed while saving", async () => {
    const ai = { name: "AI.pdf", base64: "QQ==" };
    const { deps, saves } = setup({ ...saved, resumes: [...saved.resumes, ai] });
    let finish = () => {};
    deps.save = (patch: Partial<Settings>) => {
      saves.push(patch);
      return new Promise<void>((r) => (finish = r));
    };
    await initOptions(document, deps);
    $("#save").click();
    await tick();
    document.querySelector<HTMLButtonElement>("#resumeList li button")!.click();
    finish();
    await tick();
    expect(saves[0].resumes).toEqual([...saved.resumes, ai]);
    expect($("#saved").textContent).toBe("Click Save to apply");
  });

  it("saves a link typed for a resume and keeps it when the file is replaced", async () => {
    const { deps, saves } = setup(saved);
    await initOptions(document, deps);
    const link = document.querySelector<HTMLInputElement>("#resumeList li input")!;
    link.value = " https://drive.example/cv ";
    link.dispatchEvent(new Event("input"));
    expect($("#saved").textContent).toBe("Click Save to apply");
    await pick(pdf("%PDF-2", "cv.pdf"));
    $("#save").click();
    await tick();
    expect(saves[0].resumes).toEqual([{ name: "cv.pdf", base64: btoa("%PDF-2"), link: "https://drive.example/cv" }]);
    expect(document.querySelector<HTMLInputElement>("#resumeList li input")!.value).toBe("https://drive.example/cv");
  });

  it("drops a removed resume on save", async () => {
    const ai = { name: "AI.pdf", base64: "QQ==" };
    const { deps, saves } = setup({ ...saved, resumes: [...saved.resumes, ai] });
    await initOptions(document, deps);
    document.querySelector<HTMLButtonElement>("#resumeList li button")!.click();
    expect($("#resumeList").textContent).not.toContain("cv.pdf");
    expect($("#saved").textContent).toBe("Click Save to apply");
    $("#save").click();
    await new Promise((r) => setTimeout(r, 20));
    expect(saves[0].resumes).toEqual([ai]);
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
