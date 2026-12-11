import { describe, expect, it } from "vitest";
import { type DraftStore, rememberDraft, type SavedDraft } from "../src/lib/drafts";

function memoryStore() {
  const history: SavedDraft[] = [];
  const store = {
    get: async () => history.at(-1),
    set: async (_tabId: number, d: SavedDraft) => void history.push(d),
    clear: async () => {},
    watch: () => () => {},
  } satisfies DraftStore;
  return { store, history };
}

const draft = { role: "SDE II", subject: "Re SDE II", body: "Hi Jane", resumeName: "cv.pdf" };

describe("rememberDraft", () => {
  it("saves that drafting started, then the finished draft", async () => {
    const { store, history } = memoryStore();
    expect(await rememberDraft(store, 7, "jane@acme.com", async () => draft, String)).toEqual(draft);
    expect(history[0]).toMatchObject({ state: "drafting", to: "jane@acme.com" });
    expect(typeof (history[0] as { startedAt: number }).startedAt).toBe("number");
    expect(history[1]).toEqual({ state: "ready", to: "jane@acme.com", draft });
  });

  it("saves the plain error when drafting fails, and still throws", async () => {
    const { store, history } = memoryStore();
    const work = async () => {
      throw new Error("boom");
    };
    await expect(rememberDraft(store, 7, "jane@acme.com", work, () => "Claude did not answer")).rejects.toThrow("boom");
    expect(history[1]).toEqual({ state: "failed", to: "jane@acme.com", error: "Claude did not answer" });
  });
});
