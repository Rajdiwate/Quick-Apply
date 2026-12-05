// Injected on demand with chrome.scripting when the owner clicks an action. Inert otherwise.
import { collectFields, findPost } from "./collect";
import { applyFills, type Fill } from "./fill";
import type { Resume } from "../lib/storage";

type ContentRequest =
  | { type: "collect"; overwrite: boolean }
  | { type: "fill"; fills: Fill[]; resume: Resume | null }
  | { type: "findPost"; email: string };

declare global {
  interface Window {
    __quickapplyLoaded?: boolean;
  }
}

if (!window.__quickapplyLoaded) {
  window.__quickapplyLoaded = true;
  chrome.runtime.onMessage.addListener((msg: ContentRequest, _sender, sendResponse) => {
    handle(msg).then(sendResponse, (err: unknown) =>
      sendResponse({ error: err instanceof Error ? err.message : String(err) }),
    );
    return true;
  });
}

async function handle(msg: ContentRequest): Promise<unknown> {
  switch (msg.type) {
    case "collect":
      return collectFields(document, { overwrite: msg.overwrite });
    case "fill":
      return applyFills(document, msg.fills, msg.resume);
    case "findPost":
      return { post: findPost(document, msg.email) };
  }
}
