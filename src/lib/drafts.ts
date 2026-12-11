// Each tab's email draft, kept in session storage so closing the popup loses nothing.
// The worker records a draft from start to finish; the popup restores it and saves edits.
// Chrome empties session storage when the browser quits.
import type { DraftResult } from "./messages";

export type SavedDraft =
  | { state: "drafting"; to: string; startedAt: number }
  | { state: "ready"; to: string; draft: DraftResult }
  | { state: "failed"; to: string; error: string };

export type DraftStore = {
  get: (tabId: number) => Promise<SavedDraft | undefined>;
  set: (tabId: number, d: SavedDraft) => Promise<void>;
  clear: (tabId: number) => Promise<void>;
  /** Calls `cb` on each change to the tab's draft; returns a function that stops watching. */
  watch: (tabId: number, cb: (d: SavedDraft | undefined) => void) => () => void;
};

const keyOf = (tabId: number) => `draft:${tabId}`;

export const sessionDrafts: DraftStore = {
  get: async (tabId) => (await chrome.storage.session.get(keyOf(tabId)))[keyOf(tabId)] as SavedDraft | undefined,
  set: (tabId, d) => chrome.storage.session.set({ [keyOf(tabId)]: d }),
  clear: (tabId) => chrome.storage.session.remove(keyOf(tabId)),
  watch: (tabId, cb) => {
    const listener = (changes: Record<string, chrome.storage.StorageChange>) => {
      if (keyOf(tabId) in changes) cb(changes[keyOf(tabId)]!.newValue as SavedDraft | undefined);
    };
    chrome.storage.session.onChanged.addListener(listener);
    return () => chrome.storage.session.onChanged.removeListener(listener);
  },
};

/** Runs `work`, saving that the tab's draft started, then its result or its plain error. */
export async function rememberDraft(
  store: DraftStore,
  tabId: number,
  to: string,
  work: () => Promise<DraftResult>,
  describe: (err: unknown) => string,
): Promise<DraftResult> {
  await store.set(tabId, { state: "drafting", to, startedAt: Date.now() });
  try {
    const draft = await work();
    await store.set(tabId, { state: "ready", to, draft });
    return draft;
  } catch (err) {
    await store.set(tabId, { state: "failed", to, error: describe(err) });
    throw err;
  }
}
