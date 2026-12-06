// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import type { Request, Response } from "../src/lib/messages";
import type { Settings } from "../src/lib/storage";
import { initPopup } from "../src/popup/popup";

const html = readFileSync("src/popup/popup.html", "utf8");

const ready: Settings = {
  apiKey: "k",
  profile: "p",
  templateSubject: "s",
  templateBody: "b",
  resumes: [
    { name: "cv.pdf", base64: "AA==" },
    { name: "AI.pdf", base64: "QQ==" },
  ],
};

type Replies = Partial<Record<Request["type"], Response<any> | Response<any>[]>>;

function setup(settings: Settings, replies: Replies = {}) {
  document.documentElement.innerHTML = html;
  const requests: Request[] = [];
  let opened = 0;
  const deps = {
    load: async () => settings,
    send: async (r: Request): Promise<Response<any>> => {
      requests.push(r);
      const reply = replies[r.type];
      if (Array.isArray(reply)) return reply.shift() ?? { ok: false, error: "no reply" };
      if (r.type === "gmailStatus" && !reply) return { ok: true, value: { email: "me@example.com" } };
      return reply ?? { ok: false, error: "no reply" };
    },
    activeTabId: async () => 7,
    openOptions: () => {
      opened++;
    },
    now: () => new Date("2026-12-05T12:00:00Z"),
  };
  return { deps, requests, opened: () => opened };
}

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const tick = () => new Promise((r) => setTimeout(r, 20));
const visible = (sel: string) => !$(sel).hidden && !$(sel).closest("[hidden]");

describe("popup", () => {
  beforeEach(() => {
    document.documentElement.innerHTML = "";
  });

  it("tells what is missing instead of showing the actions", async () => {
    const { deps, opened } = setup({ ...ready, apiKey: "" });
    await initPopup(document, deps);
    expect($("#missing").textContent).toContain("Add API key in Settings");
    expect(visible("#fill")).toBe(false);
    expect(visible("#to")).toBe(false);
    expect(visible("#draft")).toBe(false);
    $("#missingLink").click();
    expect(opened()).toBe(1);
  });

  it("offers Fill without a template, and replaces Email when Gmail is not signed in", async () => {
    const { deps } = setup({ ...ready, templateSubject: "", templateBody: "" }, { gmailStatus: { ok: true, value: { email: null } } });
    await initPopup(document, deps);
    expect(visible("#fill")).toBe(true);
    expect(visible("#to")).toBe(false);
    expect(visible("#draft")).toBe(false);
    expect($("#emailMissing").textContent).toContain("Sign in to Gmail and add Email template in Settings");
  });

  it("has no separate email screen: the address box and Draft are on the home screen", async () => {
    const { deps } = setup(ready);
    await initPopup(document, deps);
    expect(document.getElementById("email")).toBeNull();
    expect(visible("#to")).toBe(true);
    expect(visible("#draft")).toBe(true);
    expect(visible("#fill")).toBe(true);
  });

  it("runs fill with the overwrite flag and shows the summary", async () => {
    const { deps, requests } = setup(ready, {
      fillPage: { ok: true, value: { filled: 14, blank: ["Salary", "Start date"], embedded: false, resume: "AI.pdf" } },
    });
    await initPopup(document, deps);
    expect($<HTMLInputElement>("#overwrite").checked).toBe(false);
    $<HTMLInputElement>("#overwrite").checked = true;
    $("#fill").click();
    await tick();
    expect(requests[1]).toEqual({ type: "fillPage", tabId: 7, overwrite: true });
    expect($("#fillResult").textContent).toContain("Filled 14 fields, 2 left blank. Uploaded AI.pdf");
    expect(Array.from(document.querySelectorAll("#blankList li")).map((li) => li.textContent)).toEqual([
      "Salary",
      "Start date",
    ]);
  });

  it("shows the embedded hint", async () => {
    const { deps } = setup(ready, { fillPage: { ok: true, value: { filled: 0, blank: [], embedded: true, resume: null } } });
    await initPopup(document, deps);
    $("#fill").click();
    await tick();
    expect($("#fillResult").textContent).toContain("seems to be embedded");
  });

  it("shows a worker error in one line", async () => {
    const { deps } = setup(ready, { fillPage: { ok: false, error: "API key rejected (check Settings)" } });
    await initPopup(document, deps);
    $("#fill").click();
    await tick();
    expect($("#error").textContent).toBe("API key rejected (check Settings)");
    expect($<HTMLButtonElement>("#fill").disabled).toBe(false);
  });

  it("drafts, previews and disables Send while a placeholder remains", async () => {
    const { deps, requests } = setup(ready, {
      draftEmail: { ok: true, value: { role: "SDE II", subject: "Re {{role}}", body: "Hi {{name}}", resumeName: "cv.pdf" } },
    });
    await initPopup(document, deps);
    expect(visible("#to")).toBe(true);
    expect(visible("#draft")).toBe(true);
    $<HTMLInputElement>("#to").value = "jane@acme.com";
    $("#draft").click();
    await tick();
    expect(requests[1]).toEqual({ type: "draftEmail", tabId: 7, to: "jane@acme.com" });
    expect(visible("#preview")).toBe(true);
    expect($("#toText").textContent).toBe("jane@acme.com");
    expect($<HTMLInputElement>("#role").value).toBe("SDE II");
    const pick = $<HTMLSelectElement>("#resumePick");
    expect(Array.from(pick.options).map((o) => o.value)).toEqual(["cv.pdf", "AI.pdf"]);
    expect(pick.value).toBe("cv.pdf");
    expect($<HTMLButtonElement>("#send").disabled).toBe(true);
    expect(visible("#sendHint")).toBe(true);
    expect($("#sendHint").textContent).toContain("{{");
    $<HTMLInputElement>("#subject").value = "Re SDE II";
    $<HTMLInputElement>("#subject").dispatchEvent(new Event("input"));
    expect($<HTMLButtonElement>("#send").disabled).toBe(true);
    $<HTMLTextAreaElement>("#body").value = "Hi Jane";
    $<HTMLTextAreaElement>("#body").dispatchEvent(new Event("input"));
    expect($<HTMLButtonElement>("#send").disabled).toBe(false);
    expect(visible("#sendHint")).toBe(false);
  });

  it("swaps the resume link in the body when another resume is picked", async () => {
    const withLinks = {
      ...ready,
      resumes: [
        { name: "cv.pdf", base64: "AA==", link: "https://drive.example/cv" },
        { name: "AI.pdf", base64: "QQ==", link: "https://drive.example/ai" },
        { name: "Old.pdf", base64: "Tw==" },
      ],
    };
    const { deps } = setup(withLinks, {
      draftEmail: { ok: true, value: { role: "SDE II", subject: "Re SDE II https://drive.example/cv", body: "Hi. Resume: https://drive.example/cv", resumeName: "cv.pdf" } },
    });
    await initPopup(document, deps);
    $<HTMLInputElement>("#to").value = "jane@acme.com";
    $("#draft").click();
    await tick();
    const pick = $<HTMLSelectElement>("#resumePick");
    pick.value = "AI.pdf";
    pick.dispatchEvent(new Event("change"));
    expect($<HTMLTextAreaElement>("#body").value).toBe("Hi. Resume: https://drive.example/ai");
    expect($<HTMLInputElement>("#subject").value).toBe("Re SDE II https://drive.example/ai");
    pick.value = "Old.pdf";
    pick.dispatchEvent(new Event("change"));
    expect($<HTMLTextAreaElement>("#body").value).toBe("Hi. Resume: {{resume_link}}");
    expect($<HTMLButtonElement>("#send").disabled).toBe(true);
  });

  it("shows the duplicate warning and sends on Send anyway", async () => {
    const { deps, requests } = setup(ready, {
      draftEmail: { ok: true, value: { role: "SDE II", subject: "Re SDE II", body: "Hi Jane", resumeName: "cv.pdf" } },
      sendEmail: [
        { ok: true, value: { sent: false, duplicate: { to: "jane@acme.com", role: "SDE II", sentAt: "2026-12-03T11:00:00Z" } } },
        { ok: true, value: { sent: true } },
      ],
    });
    await initPopup(document, deps);
    $<HTMLInputElement>("#to").value = "jane@acme.com";
    $("#draft").click();
    await tick();
    $<HTMLSelectElement>("#resumePick").value = "AI.pdf";
    $("#send").click();
    await tick();
    expect(requests[2]).toEqual({
      type: "sendEmail",
      to: "jane@acme.com",
      role: "SDE II",
      subject: "Re SDE II",
      body: "Hi Jane",
      resume: "AI.pdf",
      force: false,
    });
    expect(visible("#dupWarning")).toBe(true);
    expect($("#dupWarning").textContent).toContain('Emailed jane@acme.com for "SDE II" 2 days ago');
    $("#sendAnyway").click();
    await tick();
    expect(requests[3]).toMatchObject({ type: "sendEmail", force: true });
    expect(visible("#sent")).toBe(true);
    expect($("#sent").textContent).toContain("Sent to jane@acme.com");
    $("#done").click();
    expect(visible("#home")).toBe(true);
    expect($<HTMLInputElement>("#to").value).toBe("");
  });
});
