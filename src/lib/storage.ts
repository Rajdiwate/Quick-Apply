export type Resume = { name: string; base64: string; link?: string };

export type Settings = {
  apiKey: string;
  profile: string;
  templateSubject: string;
  templateBody: string;
  resumes: Resume[];
};

/** One sent recruiter email. `sentAt` is an ISO timestamp. */
export type SentEntry = { to: string; role: string; sentAt: string };

const EMPTY: Settings = {
  apiKey: "",
  profile: "",
  templateSubject: "",
  templateBody: "",
  resumes: [],
};

export async function loadSettings(): Promise<Settings> {
  const { settings } = await chrome.storage.local.get("settings");
  // Legacy settings hold a single `resume`; the next save drops it.
  const { resume, ...rest } = (settings ?? {}) as Partial<Settings> & { resume?: Resume | null };
  return { ...EMPTY, ...rest, resumes: rest.resumes ?? (resume ? [resume] : []) };
}

/** The resume with this file name, else the first one. */
export function pickResume(resumes: Resume[], name: string | null | undefined): Resume | undefined {
  return resumes.find((r) => r.name === name) ?? resumes[0];
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const current = await loadSettings();
  await chrome.storage.local.set({ settings: { ...current, ...patch } });
}

export async function loadSentLog(): Promise<SentEntry[]> {
  const { sentLog } = await chrome.storage.local.get("sentLog");
  return (sentLog as SentEntry[] | undefined) ?? [];
}

export async function saveSentLog(log: SentEntry[]): Promise<void> {
  await chrome.storage.local.set({ sentLog: log });
}

/** Human labels of the settings "Fill this page" needs that are still empty. */
export function missingForFill(s: Settings): string[] {
  const missing: string[] = [];
  if (!s.apiKey.trim()) missing.push("API key");
  if (!s.profile.trim()) missing.push("About me");
  if (!s.resumes.length) missing.push("Resume");
  return missing;
}

/** Human labels of the settings "Email recruiter" needs that are still empty (Gmail sign-in aside). */
export function missingForEmail(s: Settings): string[] {
  const missing: string[] = [];
  if (!s.apiKey.trim()) missing.push("API key");
  if (!s.templateSubject.trim() || !s.templateBody.trim()) missing.push("Email template");
  if (!s.resumes.length) missing.push("Resume");
  return missing;
}
