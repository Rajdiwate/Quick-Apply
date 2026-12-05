import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withKeepAlive } from "../src/lib/keepalive";

describe("withKeepAlive", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("pings while the work runs and stops afterwards, even when the work throws", async () => {
    let pings = 0;
    const ping = () => {
      pings++;
    };
    let finish!: (v: string) => void;
    const work = new Promise<string>((r) => (finish = r));
    const result = withKeepAlive(() => work, { ping, everyMs: 20_000 });
    await vi.advanceTimersByTimeAsync(50_000);
    expect(pings).toBe(2);
    finish("done");
    expect(await result).toBe("done");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pings).toBe(2);

    const failing = withKeepAlive(async () => {
      throw new Error("boom");
    }, { ping, everyMs: 20_000 });
    await expect(failing).rejects.toThrow("boom");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pings).toBe(2);
  });
});
