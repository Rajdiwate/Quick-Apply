// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import type { DraftStore, SavedDraft } from "../src/lib/drafts";
import type { Request, Response } from "../src/lib/messages";
import type { SentEntry, Settings } from "../src/lib/storage";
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

// What chrome.storage.session holds per tab, shared by every popup a test opens.
function memoryDrafts() {
  const saved = new Map<number, SavedDraft>();
  const watchers = new Set<(tabId: number) => void>();
  const changed = (tabId: number) => {
    for (const watcher of [...watchers]) watcher(tabId);
  };
  const store: DraftStore = {
    get: async (tabId) => saved.get(tabId),
    set: async (tabId, d) => {
      saved.set(tabId, d);
      changed(tabId);
    },
    clear: async (tabId) => {
      saved.delete(tabId);
      changed(tabId);
    },
    watch: (tabId, cb) => {
      const watcher = (id: number) => {
        if (id === tabId) cb(saved.get(tabId));
      };
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
  };
  return { store, saved };
}

function setup(
  settings: Settings,
  replies: Replies = {},
  { drafts = memoryDrafts().store, log = [] as SentEntry[] } = {},
) {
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
    drafts,
    sentLog: async () => log,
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

  describe("keeping the draft when the popup closes", () => {
    const drafted = { role: "SDE II", subject: "Re SDE II", body: "Hi Jane", resumeName: "cv.pdf" };
    const startedAt = new Date("2026-12-05T11:59:30Z").getTime();

    it("brings back the draft with its edits when the popup opens again", async () => {
      const { store } = memoryDrafts();
      const first = setup(ready, { draftEmail: { ok: true, value: drafted } }, { drafts: store });
      await initPopup(document, first.deps);
      $<HTMLInputElement>("#to").value = "Jane@acme.com";
      $("#draft").click();
      await tick();
      $<HTMLTextAreaElement>("#body").value = "Hi Jane, edited";
      $<HTMLTextAreaElement>("#body").dispatchEvent(new Event("input"));
      $<HTMLSelectElement>("#resumePick").value = "AI.pdf";
      $<HTMLSelectElement>("#resumePick").dispatchEvent(new Event("change"));
      await tick();

      const second = setup(ready, {}, { drafts: store });
      await initPopup(document, second.deps);
      expect(visible("#preview")).toBe(true);
      expect($("#toText").textContent).toBe("jane@acme.com");
      expect($<HTMLInputElement>("#role").value).toBe("SDE II");
      expect($<HTMLInputElement>("#subject").value).toBe("Re SDE II");
      expect($<HTMLTextAreaElement>("#body").value).toBe("Hi Jane, edited");
      expect($<HTMLSelectElement>("#resumePick").value).toBe("AI.pdf");
      expect($<HTMLButtonElement>("#send").disabled).toBe(false);
      expect(second.requests.map((r) => r.type)).toEqual(["gmailStatus"]);
    });

    it("shows a draft that finished while the popup was closed", async () => {
      const { store, saved } = memoryDrafts();
      saved.set(7, { state: "ready", to: "jane@acme.com", draft: drafted });
      await initPopup(document, setup(ready, {}, { drafts: store }).deps);
      expect(visible("#preview")).toBe(true);
      expect($<HTMLTextAreaElement>("#body").value).toBe("Hi Jane");
    });

    it("waits for a draft that is still being written, then shows it", async () => {
      const { store, saved } = memoryDrafts();
      saved.set(7, { state: "drafting", to: "jane@acme.com", startedAt });
      await initPopup(document, setup(ready, {}, { drafts: store }).deps);
      expect(visible("#home")).toBe(true);
      expect($<HTMLInputElement>("#to").value).toBe("jane@acme.com");
      expect($<HTMLButtonElement>("#draft").disabled).toBe(true);
      expect($("#draft").textContent).toBe("Drafting…");
      await store.set(7, { state: "ready", to: "jane@acme.com", draft: drafted });
      expect(visible("#preview")).toBe(true);
      expect($<HTMLTextAreaElement>("#body").value).toBe("Hi Jane");
      expect($<HTMLButtonElement>("#draft").disabled).toBe(false);
      expect($("#draft").textContent).toBe("Draft");
    });

    it("says why a draft failed while the popup was closed, once", async () => {
      const { store, saved } = memoryDrafts();
      saved.set(7, { state: "drafting", to: "jane@acme.com", startedAt });
      await initPopup(document, setup(ready, {}, { drafts: store }).deps);
      await store.set(7, { state: "failed", to: "jane@acme.com", error: "Claude did not answer (500); try again" });
      expect(visible("#home")).toBe(true);
      expect($("#error").textContent).toBe("Claude did not answer (500); try again");
      expect($<HTMLButtonElement>("#draft").disabled).toBe(false);

      await initPopup(document, setup(ready, {}, { drafts: store }).deps);
      expect(visible("#error")).toBe(false);
    });

    it("lets you draft again when a draft started over 2 minutes ago never finished", async () => {
      const { store, saved } = memoryDrafts();
      saved.set(7, { state: "drafting", to: "jane@acme.com", startedAt: new Date("2026-12-05T11:57:59Z").getTime() });
      await initPopup(document, setup(ready, {}, { drafts: store }).deps);
      expect($<HTMLInputElement>("#to").value).toBe("jane@acme.com");
      expect($<HTMLButtonElement>("#draft").disabled).toBe(false);
    });

    it("forgets the draft on Back and once it is sent", async () => {
      const { store, saved } = memoryDrafts();
      saved.set(7, { state: "ready", to: "jane@acme.com", draft: drafted });
      await initPopup(document, setup(ready, {}, { drafts: store }).deps);
      $("#previewBack").click();
      await tick();
      expect(saved.has(7)).toBe(false);

      saved.set(7, { state: "ready", to: "jane@acme.com", draft: drafted });
      await initPopup(document, setup(ready, { sendEmail: { ok: true, value: { sent: true } } }, { drafts: store }).deps);
      $("#send").click();
      await tick();
      expect(visible("#sent")).toBe(true);
      expect(saved.has(7)).toBe(false);
    });
  });

  describe("checking for a recent email before drafting", () => {
    const log = [{ to: "jane@acme.com", role: "Staff Engineer", sentAt: "2026-12-04T12:00:00Z" }];

    it("warns without asking Claude when the address was emailed in the last 48 hours, for any role", async () => {
      const { deps, requests } = setup(ready, {}, { log });
      await initPopup(document, deps);
      $<HTMLInputElement>("#to").value = "Jane@Acme.com";
      $("#draft").click();
      await tick();
      expect(requests.map((r) => r.type)).toEqual(["gmailStatus"]);
      expect(visible("#home")).toBe(true);
      expect(visible("#draftDup")).toBe(true);
      expect($("#draftDup").textContent).toContain('Emailed jane@acme.com for "Staff Engineer" 1 day ago');
    });

    it("drafts on Draft anyway", async () => {
      const value = { role: "SDE II", subject: "Re SDE II", body: "Hi Jane", resumeName: "cv.pdf" };
      const { deps, requests } = setup(ready, { draftEmail: { ok: true, value } }, { log });
      await initPopup(document, deps);
      $<HTMLInputElement>("#to").value = "jane@acme.com";
      $("#draft").click();
      await tick();
      $("#draftAnyway").click();
      await tick();
      expect(requests[1]).toEqual({ type: "draftEmail", tabId: 7, to: "jane@acme.com" });
      expect(visible("#preview")).toBe(true);
    });

    it("hides the warning once the address changes", async () => {
      const { deps } = setup(ready, {}, { log });
      await initPopup(document, deps);
      $<HTMLInputElement>("#to").value = "jane@acme.com";
      $("#draft").click();
      await tick();
      $<HTMLInputElement>("#to").value = "bob@acme.com";
      $<HTMLInputElement>("#to").dispatchEvent(new Event("input"));
      expect(visible("#draftDup")).toBe(false);
    });
  });
});
