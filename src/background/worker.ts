// Service worker: routes popup/options requests to the flows and owns every network call.
import Anthropic from "@anthropic-ai/sdk";
import { draftEmail as draftWithClaude, makeClient, planFills } from "../lib/claude";
import { rememberDraft, sessionDrafts } from "../lib/drafts";
import { draftEmail, fillPage, sendEmail, type Ports } from "../lib/flows";
import { getToken, GmailAuthError, sendMail, signedInEmail, signOut } from "../lib/gmail";
import { withKeepAlive } from "../lib/keepalive";
import type { GmailStatus, Request, Response } from "../lib/messages";
import { loadSentLog, loadSettings, saveSentLog } from "../lib/storage";

const ports: Ports = {
  settings: loadSettings,
  inject: async (tabId) => {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    } catch {
      throw new PageError();
    }
  },
  tab: async (tabId, msg) => {
    let reply: any;
    try {
      reply = await chrome.tabs.sendMessage(tabId, msg);
    } catch {
      throw new PageError();
    }
    if (reply === undefined) throw new PageError();
    if (reply && typeof reply === "object" && "error" in reply) throw new Error(String(reply.error));
    return reply;
  },
  client: makeClient,
  plan: planFills,
  draft: draftWithClaude,
  token: getToken,
  send: sendMail,
  log: loadSentLog,
  saveLog: saveSentLog,
  now: () => new Date(),
};

class PageError extends Error {
  constructor() {
    super("Could not read the page; reload it and try again");
  }
}

async function gmailStatus(interactive: boolean): Promise<GmailStatus> {
  const token = await getToken(interactive);
  if (!token) return { email: null };
  try {
    return { email: await signedInEmail(token) };
  } catch {
    await chrome.identity.removeCachedAuthToken({ token });
    return { email: null };
  }
}

async function handle(req: Request): Promise<unknown> {
  switch (req.type) {
    case "fillPage":
      return fillPage(ports, req.tabId, req.overwrite);
    case "draftEmail":
      // Saved per tab, so a popup closed mid-draft still finds the draft when it opens again.
      return rememberDraft(sessionDrafts, req.tabId, req.to, () => draftEmail(ports, req.tabId, req.to), describeError);
    case "sendEmail":
      return sendEmail(ports, req);
    case "gmailStatus":
      return gmailStatus(false);
    case "gmailSignIn":
      return gmailStatus(true);
    case "gmailSignOut":
      await signOut();
      return { email: null } satisfies GmailStatus;
  }
}

export function describeError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return "API key rejected (check Settings)";
  if (err instanceof Anthropic.APIConnectionError) return "Could not reach Claude; check your connection";
  if (err instanceof Anthropic.RateLimitError) return "Claude is rate-limited right now; try again in a minute";
  if (err instanceof Anthropic.APIError) return `Claude did not answer (${err.status ?? "error"}); try again`;
  if (err instanceof GmailAuthError || err instanceof Error) return err.message;
  return String(err);
}

chrome.tabs.onRemoved.addListener((tabId) => void sessionDrafts.clear(tabId));

chrome.runtime.onMessage.addListener((req: Request, _sender, sendResponse: (r: Response<unknown>) => void) => {
  withKeepAlive(() => handle(req), { ping: () => chrome.runtime.getPlatformInfo() }).then(
    (value) => sendResponse({ ok: true, value }),
    (err: unknown) => sendResponse({ ok: false, error: describeError(err) }),
  );
  return true;
});
