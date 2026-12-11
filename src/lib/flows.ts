// The three flows, written against injected ports so they can be tested without Chrome.
import type Anthropic from "@anthropic-ai/sdk";
import type { FieldDesc, PageContext } from "../content/collect";
import type { FillOutcome } from "../content/fill";
import type { draftEmail as draftWithClaude, planFills } from "./claude";
import { buildMime } from "./gmail";
import type { DraftResult, FillResult, Request, SendResult } from "./messages";
import { appendSent, findRecentDuplicate } from "./sentLog";
import { missingForEmail, missingForFill, pickResume, type SentEntry, type Settings } from "./storage";
import { fillTemplate, hasUnfilled, placeholders } from "./template";

export type Ports = {
  settings: () => Promise<Settings>;
  inject: (tabId: number) => Promise<void>;
  tab: (tabId: number, msg: unknown) => Promise<any>;
  client: (apiKey: string) => Anthropic;
  plan: typeof planFills;
  draft: typeof draftWithClaude;
  token: (interactive: boolean) => Promise<string | null>;
  send: (token: string, mime: string) => Promise<void>;
  log: () => Promise<SentEntry[]>;
  saveLog: (log: SentEntry[]) => Promise<void>;
  now: () => Date;
};

type Collected = { fields: FieldDesc[]; context: PageContext; hasIframes: boolean };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function readySettings(p: Ports, missing: (s: Settings) => string[]): Promise<Settings> {
  const s = await p.settings();
  const gaps = missing(s);
  if (gaps.length) throw new Error(`Missing in Settings: ${gaps.join(", ")}`);
  return s;
}

export async function fillPage(p: Ports, tabId: number, overwrite: boolean): Promise<FillResult> {
  const s = await readySettings(p, missingForFill);
  await p.inject(tabId);
  const collected: Collected = await p.tab(tabId, { type: "collect", overwrite });
  if (collected.fields.length === 0) {
    return { filled: 0, blank: [], embedded: collected.hasIframes, resume: null };
  }
  const plan = await p.plan(p.client(s.apiKey), s, collected.fields, collected.context);
  const resume = pickResume(s.resumes, plan.resume) ?? null;
  const outcome: FillOutcome = await p.tab(tabId, { type: "fill", fills: plan.fills, resume });
  const labelOf = new Map(collected.fields.map((f) => [f.id, f.label || f.id]));
  const fileIds = new Set(collected.fields.filter((f) => f.kind === "file").map((f) => f.id));
  const uploaded = plan.fills.some((f) => f.value === "resume" && fileIds.has(f.id) && outcome.filled.includes(f.id));
  return {
    filled: outcome.filled.length,
    blank: outcome.blank.map((id) => labelOf.get(id) ?? id),
    embedded: false,
    resume: uploaded ? (resume?.name ?? null) : null,
  };
}

export async function draftEmail(p: Ports, tabId: number, to: string): Promise<DraftResult> {
  const email = to.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new Error("Enter a valid email address");
  const s = await readySettings(p, missingForEmail);
  await p.inject(tabId);
  const { post } = (await p.tab(tabId, { type: "findPost", email })) as { post: string };
  const draft = await p.draft(p.client(s.apiKey), s, post);
  // Only the template's own blanks take values from the post. A requested detail's blank is
  // filled from the profile by Claude, or by hand in the preview.
  const names = placeholders(`${s.templateSubject}\n${s.templateBody}`);
  const found = Object.fromEntries(draft.values.filter((v) => names.includes(v.name)).map((v) => [v.name, v.value]));
  // The detected job title and a {{role}} blank are the same fact; use whichever Claude filled.
  const role = draft.role || found.role || "";
  const resume = pickResume(s.resumes, draft.resume);
  const values = { ...found, role: found.role || role || null, resume_link: resume?.link || null };
  // With no post there is nothing to tailor to, so the template keeps its blanks and Send stays blocked.
  const body = post && draft.body.trim() ? draft.body : s.templateBody;
  return {
    role,
    subject: fillTemplate(s.templateSubject, values),
    body: fillTemplate(body, values),
    resumeName: resume?.name ?? "",
  };
}

export async function sendEmail(p: Ports, req: Extract<Request, { type: "sendEmail" }>): Promise<SendResult> {
  if (hasUnfilled(req.subject) || hasUnfilled(req.body)) {
    throw new Error("Fill in the remaining {{...}} blanks before sending");
  }
  const s = await readySettings(p, missingForEmail);
  const attachment = s.resumes.find((r) => r.name === req.resume);
  if (!attachment) throw new Error("Pick a resume to attach");
  const log = await p.log();
  const now = p.now();
  if (!req.force) {
    const duplicate = findRecentDuplicate(log, req.to, req.role, now);
    if (duplicate) return { sent: false, duplicate };
  }
  const token = await p.token(false);
  if (!token) throw new Error("Gmail is not signed in (sign in in Settings)");
  const mime = buildMime({ to: req.to, subject: req.subject, body: req.body, attachment });
  await p.send(token, mime);
  await p.saveLog(appendSent(log, { to: req.to, role: req.role, sentAt: now.toISOString() }, now));
  return { sent: true };
}
