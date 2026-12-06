// Messages between the popup/options pages and the service worker.
import type { SentEntry } from "./storage";

export type Request =
  | { type: "fillPage"; tabId: number; overwrite: boolean }
  | { type: "draftEmail"; tabId: number; to: string }
  | { type: "sendEmail"; to: string; role: string; subject: string; body: string; resume: string; force: boolean }
  | { type: "gmailStatus" }
  | { type: "gmailSignIn" }
  | { type: "gmailSignOut" };

export type FillResult = { filled: number; blank: string[]; embedded: boolean; resume: string | null };
export type DraftResult = { role: string; subject: string; body: string; resumeName: string };
export type SendResult = { sent: true } | { sent: false; duplicate: SentEntry };
export type GmailStatus = { email: string | null };

export type Response<T> = { ok: true; value: T } | { ok: false; error: string };

export type ResultFor<R extends Request> = R extends { type: "fillPage" }
  ? FillResult
  : R extends { type: "draftEmail" }
    ? DraftResult
    : R extends { type: "sendEmail" }
      ? SendResult
      : GmailStatus;

/** Sends a request to the worker and unwraps its response, throwing the plain error line. */
export async function ask<R extends Request>(req: R): Promise<ResultFor<R>> {
  const res = (await chrome.runtime.sendMessage(req)) as Response<ResultFor<R>> | undefined;
  if (!res) throw new Error("The extension did not answer; reload it and try again");
  if (!res.ok) throw new Error(res.error);
  return res.value;
}
