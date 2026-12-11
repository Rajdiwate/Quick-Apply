import type { SentEntry } from "./storage";

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

function norm(s: string): string {
  return s.trim().replace(/\s+/g, " ").toLowerCase();
}

/** The most recent entry with the same address and role (any role when null) inside the window, if any. */
export function findRecentDuplicate(
  log: SentEntry[],
  to: string,
  role: string | null,
  now: Date,
  windowMs = 48 * HOUR,
): SentEntry | undefined {
  const since = now.getTime() - windowMs;
  return log
    .filter((e) => norm(e.to) === norm(to) && (role === null || norm(e.role) === norm(role)))
    .filter((e) => Date.parse(e.sentAt) >= since)
    .sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt))[0];
}

/** Appends an entry and drops everything older than `keepMs`. */
export function appendSent(
  log: SentEntry[],
  entry: SentEntry,
  now: Date,
  keepMs = 90 * DAY,
): SentEntry[] {
  const cutoff = now.getTime() - keepMs;
  return [...log, entry].filter((e) => Date.parse(e.sentAt) >= cutoff);
}
