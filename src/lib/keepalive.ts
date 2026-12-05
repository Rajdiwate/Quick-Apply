// Chrome stops an MV3 service worker after 30 s idle; only extension API calls reset the timer.
// Pinging a cheap API while a Claude call is in flight keeps the worker alive until it answers.

export async function withKeepAlive<T>(
  work: () => Promise<T>,
  opts: { ping: () => unknown; everyMs?: number },
): Promise<T> {
  const timer = setInterval(() => {
    try {
      void opts.ping();
    } catch {
      // A failed ping is harmless; the next one may succeed.
    }
  }, opts.everyMs ?? 20_000);
  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}
