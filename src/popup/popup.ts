import { type DraftStore, type SavedDraft, sessionDrafts } from "../lib/drafts";
import { ask, type DraftResult, type FillResult, type Request, type Response, type SendResult } from "../lib/messages";
import { findRecentDuplicate } from "../lib/sentLog";
import { loadSentLog, loadSettings, missingForEmail, missingForFill, type SentEntry, type Settings } from "../lib/storage";
import { hasUnfilled } from "../lib/template";

export type PopupDeps = {
  load: () => Promise<Settings>;
  send: (r: Request) => Promise<Response<any>>;
  activeTabId: () => Promise<number>;
  drafts: DraftStore;
  sentLog: () => Promise<SentEntry[]>;
  openOptions: () => void;
  now: () => Date;
};

const SCREENS = ["home", "fillResult", "preview", "sent"] as const;
type Screen = (typeof SCREENS)[number];

// A draft still "drafting" after this long was cut off (the worker stopped), so Draft is offered again.
const STALE_DRAFT_MS = 2 * 60_000;

export function daysAgo(sentAt: string, now: Date): string {
  const days = Math.round((now.getTime() - Date.parse(sentAt)) / 86400000);
  if (days <= 0) return "today";
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

export async function initPopup(doc: Document, deps: PopupDeps): Promise<void> {
  const $ = <T extends HTMLElement>(id: string) => doc.getElementById(id) as T;
  const error = $("error");
  const to = $<HTMLInputElement>("to");
  const draft = $<HTMLButtonElement>("draft");

  const show = (screen: Screen) => {
    for (const s of SCREENS) $(s).hidden = s !== screen;
    error.hidden = true;
    error.textContent = "";
  };
  const fail = (message: string) => {
    error.textContent = message;
    error.hidden = false;
  };

  /** Runs a worker request while the button shows `busyLabel`; returns null on failure (error shown). */
  async function run<T>(button: HTMLButtonElement, busyLabel: string, req: Request): Promise<T | null> {
    const label = button.textContent;
    button.disabled = true;
    button.textContent = busyLabel;
    try {
      const res = await deps.send(req);
      if (!res.ok) {
        fail(res.error);
        return null;
      }
      return res.value as T;
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  }

  $("settingsLink").addEventListener("click", deps.openOptions);
  $("missingLink").addEventListener("click", deps.openOptions);

  const tabId = await deps.activeTabId();
  const settings = await deps.load();
  const forFill = missingForFill(settings);
  const forEmail = missingForEmail(settings);
  if (forFill.length) {
    $("missingText").textContent = `Add ${forFill.join(", ")} in Settings`;
    $("missing").hidden = false;
    $("actions").hidden = true;
  }
  $<HTMLInputElement>("overwrite").checked = false;
  show("home");

  // Email needs Gmail and the template as well; check before any paid draft.
  const shared = forEmail.some((m) => forFill.includes(m));
  const status = await deps.send({ type: "gmailStatus" });
  const signedIn = status.ok && (status.value as { email: string | null }).email !== null;
  const extra = forEmail.filter((m) => !forFill.includes(m));
  const problems = [...(signedIn ? [] : ["Sign in to Gmail"]), ...(extra.length ? [`add ${extra.join(", ")}`] : [])];
  if (shared || problems.length) {
    to.hidden = true;
    draft.hidden = true;
    if (!shared) {
      $("emailMissing").textContent = `${problems.join(" and ")} in Settings`;
      $("emailMissing").hidden = false;
    }
  }

  // Fill this page
  const fill = $<HTMLButtonElement>("fill");
  fill.addEventListener("click", async () => {
    const result = await run<FillResult>(fill, "Filling…", {
      type: "fillPage",
      tabId,
      overwrite: $<HTMLInputElement>("overwrite").checked,
    });
    if (!result) return;
    const list = $("blankList");
    list.innerHTML = "";
    if (result.embedded) {
      $("fillSummary").textContent = "The form seems to be embedded; open it in its own tab and try again.";
    } else if (result.filled === 0 && result.blank.length === 0) {
      $("fillSummary").textContent = "No fillable fields on this page.";
    } else {
      const n = result.filled;
      const m = result.blank.length;
      const uploaded = result.resume ? `. Uploaded ${result.resume}` : "";
      $("fillSummary").textContent = `Filled ${n} ${n === 1 ? "field" : "fields"}, ${m} left blank${uploaded}`;
      for (const label of result.blank) {
        const li = doc.createElement("li");
        li.textContent = label;
        list.appendChild(li);
      }
    }
    show("fillResult");
  });
  $("fillDone").addEventListener("click", () => show("home"));

  // Email recruiter
  const role = $<HTMLInputElement>("role");
  const subject = $<HTMLInputElement>("subject");
  const body = $<HTMLTextAreaElement>("body");
  const resumePick = $<HTMLSelectElement>("resumePick");
  const sendButton = $<HTMLButtonElement>("send");
  for (const r of settings.resumes) {
    const option = doc.createElement("option");
    option.value = option.textContent = r.name;
    resumePick.appendChild(option);
  }
  const dupWarning = $("dupWarning");

  $("previewBack").addEventListener("click", () => {
    void deps.drafts.clear(tabId);
    show("home");
  });

  const refreshSend = () => {
    const unfilled = hasUnfilled(subject.value) || hasUnfilled(body.value);
    sendButton.disabled = unfilled;
    $("sendHint").hidden = !unfilled;
  };
  // Every edit is saved, so the popup reopens on the draft as it was left.
  const keepEdits = () =>
    void deps.drafts.set(tabId, {
      state: "ready",
      to: $("toText").textContent ?? "",
      draft: { role: role.value, subject: subject.value, body: body.value, resumeName: resumePick.value },
    });
  subject.addEventListener("input", refreshSend);
  body.addEventListener("input", refreshSend);
  for (const field of [role, subject, body]) field.addEventListener("input", keepEdits);

  // The link in the email follows the resume that will be attached.
  const linkOf = (name: string) => settings.resumes.find((r) => r.name === name)?.link || "{{resume_link}}";
  let attached = "";
  resumePick.addEventListener("change", () => {
    const [from, to] = [linkOf(attached), linkOf(resumePick.value)];
    subject.value = subject.value.split(from).join(to);
    body.value = body.value.split(from).join(to);
    attached = resumePick.value;
    refreshSend();
    keepEdits();
  });

  const showDraft = (address: string, d: DraftResult) => {
    to.value = address;
    $("toText").textContent = address.toLowerCase();
    role.value = d.role;
    subject.value = d.subject;
    body.value = d.body;
    resumePick.value = attached = d.resumeName;
    dupWarning.hidden = true;
    refreshSend();
    show("preview");
  };

  // Checks the sent log before drafting, so no Claude call is spent on someone emailed in the last
  // 48 hours. Only the address is known before the draft names the role, so any role counts.
  const draftDup = $("draftDup");
  const startDraft = async (checkRecent: boolean) => {
    const address = to.value.trim();
    const recent = checkRecent && findRecentDuplicate(await deps.sentLog(), address, null, deps.now());
    if (recent) {
      $("draftDupText").textContent = `Emailed ${recent.to} for "${recent.role}" ${daysAgo(recent.sentAt, deps.now())}.`;
      draftDup.hidden = false;
      return;
    }
    draftDup.hidden = true;
    const result = await run<DraftResult>(draft, "Drafting…", { type: "draftEmail", tabId, to: address });
    if (!result) {
      // The error is on screen; the copy the worker saved would only repeat it on the next open.
      void deps.drafts.clear(tabId);
      return;
    }
    showDraft(address, result);
  };
  draft.addEventListener("click", () => void startDraft(true));
  $("draftAnyway").addEventListener("click", () => void startDraft(false));
  to.addEventListener("input", () => (draftDup.hidden = true));

  const sendNow = async (button: HTMLButtonElement, force: boolean) => {
    const result = await run<SendResult>(button, "Sending…", {
      type: "sendEmail",
      to: $("toText").textContent ?? "",
      role: role.value.trim(),
      subject: subject.value,
      body: body.value,
      resume: resumePick.value,
      force,
    });
    if (!result) return;
    if (!result.sent) {
      const d = result.duplicate;
      $("dupText").textContent = `Emailed ${d.to} for "${d.role}" ${daysAgo(d.sentAt, deps.now())}.`;
      dupWarning.hidden = false;
      return;
    }
    void deps.drafts.clear(tabId);
    $("sentText").textContent = `Sent to ${$("toText").textContent}`;
    show("sent");
  };
  sendButton.addEventListener("click", () => void sendNow(sendButton, false));
  $("sendAnyway").addEventListener("click", () => void sendNow($<HTMLButtonElement>("sendAnyway"), true));
  $("done").addEventListener("click", () => {
    to.value = "";
    show("home");
  });
  to.addEventListener("keydown", (e) => {
    if (e.key === "Enter") draft.click();
  });
  if (to.hidden) return;

  // Shows a draft saved for this tab: the preview when it is ready, the error when it failed.
  const restore = (saved: SavedDraft | undefined) => {
    if (saved?.state === "ready") showDraft(saved.to, saved.draft);
    if (saved?.state === "failed") {
      fail(saved.error);
      void deps.drafts.clear(tabId);
    }
  };
  let waiting = false;
  const label = draft.textContent;
  const stop = deps.drafts.watch(tabId, (next) => {
    if (!waiting || next?.state === "drafting") return;
    waiting = false;
    stop();
    draft.disabled = false;
    draft.textContent = label;
    restore(next);
  });
  // Read after watching starts, so a draft that finishes in between is not missed.
  const saved = await deps.drafts.get(tabId);
  if (saved) to.value = saved.to;
  if (saved?.state === "drafting" && deps.now().getTime() - saved.startedAt < STALE_DRAFT_MS) {
    waiting = true;
    draft.disabled = true;
    draft.textContent = "Drafting…";
  } else {
    stop();
    restore(saved);
  }
  to.focus();
}

if (typeof chrome !== "undefined" && chrome.runtime?.id && document.getElementById("fill")) {
  void initPopup(document, {
    load: loadSettings,
    send: async (r) => {
      try {
        return { ok: true, value: await ask(r) };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
    activeTabId: async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error("No active tab");
      return tab.id;
    },
    drafts: sessionDrafts,
    sentLog: loadSentLog,
    openOptions: () => void chrome.runtime.openOptionsPage(),
    now: () => new Date(),
  });
}
